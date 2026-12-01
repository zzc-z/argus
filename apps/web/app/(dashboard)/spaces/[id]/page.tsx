'use client'

/**
 * 研究空间详情 —— `/spaces/[id]`。
 *
 * 设计稿：`docs/design/proposals/new-modules.html` 的「空间详情」画板（2026-11-29 评审通过）。
 * 左栏提问框与研究 / 资料列表，右栏研究要求、资料和图谱入口。
 *
 * 空间存在浏览器本地（`lib/research/spaces.ts`），研究与资料从接口取、按 id 过滤——
 * 被删掉的取不到就不显示。从这里发起的提问，报告落盘后在本页打开时认领进空间。
 */

import type { Route } from 'next'
import { useParams, useRouter } from 'next/navigation'
import { useEffect, useEffectEvent, useState } from 'react'
import { useLocale, useTranslations } from 'use-intl'

import { Toolbar } from '@/components/shell'
import type { ReportSummaryV } from '@/lib/api/reports'
import type { SourceV } from '@/lib/api/sources'
import { useUser } from '@/lib/auth'
import type { Locale } from '@/lib/i18n/config'
import { setResearchDraft } from '@/lib/research/draft'
import { claimReports, useSpaces, type Space, type SpacePatch } from '@/lib/research/spaces'
import { readableQuestion } from '@/lib/research/threads'

import { rowTimeOf } from '../../reports/lib/dates'
import { ItemPicker, type PickerItem } from '../components/ItemPicker'
import { SpaceComposer } from '../components/SpaceComposer'
import { SpaceHeader } from '../components/SpaceHeader'
import { SpaceMissing } from '../components/SpaceMissing'
import { SpaceSidebar } from '../components/SpaceSidebar'
import { SpaceTabs } from '../components/SpaceTabs'
import { itemsOfSpace, useSpaceData, type SpaceData } from '../lib/useSpaceData'

/** 「添加已有研究」列最近多少份。 */
const PICKER_REPORTS = 100
const NS = 'spaces.detail'

type Picking = 'reports' | 'sources' | null

export default function SpacePage() {
  const { id } = useParams<{ id: string }>()
  const { user } = useUser()
  const { spaces } = useSpaces(user?.id)
  const space = spaces.find((s) => s.id === id)

  if (!user) return null
  if (!space) return <NotFound />
  return <SpaceDetail key={space.id} space={space} spaces={spaces} userId={user.id} />
}

function SpaceDetail({
  space,
  spaces,
  userId,
}: {
  space: Space
  spaces: readonly Space[]
  userId: number
}) {
  const router = useRouter()
  const t = useTranslations(NS)
  const { updateSpace } = useSpaces(userId)
  const onUpdate = (patch: SpacePatch) => updateSpace(space.id, patch)
  const { data, errorText } = useSpaceData()
  const [picking, setPicking] = useState<Picking>(null)
  const items = data ? itemsOfSpace(data, space) : null
  const reports = items?.reports ?? null
  const sources = items?.sources ?? null

  // 认领从本空间发起、现在已经落盘的研究。写的是 localStorage，经订阅回到渲染。
  const claim = useEffectEvent((all: readonly ReportSummaryV[]) => {
    // **别的空间已认领的报告不抢**：两个空间问了同一个问题时，
    // 按问题文本匹配会两边都命中——不排除的话同一份报告会出现在两个空间里。
    const claimedElsewhere = new Set<number>()
    for (const s of spaces) {
      if (s.id === space.id) continue
      for (const id of s.reportIds) claimedElsewhere.add(id)
    }
    const patch = claimReports(space, all, Date.now(), claimedElsewhere)
    if (patch) onUpdate(patch)
  })
  useEffect(() => {
    if (data) claim(data.reports)
  }, [data])

  // 先记一条待认领，再把问题带到研究页（那边由用户确认后发送）。
  const ask = (question: string) => {
    const at = Date.now()
    onUpdate({ pending: [...space.pending, { question, at }] })
    setResearchDraft({ question, origin: { userId, spaceId: space.id, at } })
    router.push('/explore' as Route)
  }

  return (
    <div className="flex min-h-full flex-col">
      <Toolbar crumb={t('crumb')} title={space.name} />
      <div className="px-10 pt-1 pb-12">
        <div className="mx-auto grid w-full max-w-[1120px] grid-cols-[minmax(0,1fr)_300px] items-start gap-7">
          <div className="min-w-0">
            <SpaceHeader space={space} onSave={onUpdate} />
            <SpaceComposer sourceCount={sources?.length ?? null} onAsk={ask} />
            {errorText ? (
              <p role="alert" className="mt-0 mb-3 text-[13px] text-caution">
                {errorText}
              </p>
            ) : null}
            <SpaceTabs
              reports={reports}
              sources={sources}
              onAddReports={() => setPicking('reports')}
              onAddSources={() => setPicking('sources')}
              onRemoveReports={(ids) => onUpdate({ reportIds: without(space.reportIds, ids) })}
              onRemoveSource={(id) => onUpdate({ sourceIds: space.sourceIds.filter((v) => v !== id) })}
            />
          </div>
          <SpaceSidebar
            space={space}
            sources={sources}
            empty={reports?.length === 0 && sources?.length === 0}
            onSaveInstructions={(instructions) => onUpdate({ instructions })}
            onAddSources={() => setPicking('sources')}
          />
        </div>
      </div>
      {picking && data ? (
        <Picker kind={picking} data={data} space={space} onUpdate={onUpdate} onClose={() => setPicking(null)} />
      ) : null}
    </div>
  )
}

function Picker({
  kind,
  data,
  space,
  onUpdate,
  onClose,
}: {
  kind: 'reports' | 'sources'
  data: SpaceData
  space: Space
  onUpdate: (patch: SpacePatch) => void
  onClose: () => void
}) {
  const t = useTranslations(NS)
  const locale = useLocale()
  if (kind === 'reports') {
    return (
      <ItemPicker
        title={t('pickReportsTitle')}
        emptyText={t('pickReportsEmpty')}
        items={reportItems(data.reports, space.reportIds, locale)}
        onAdd={(ids) => onUpdate({ reportIds: [...new Set([...ids, ...space.reportIds])] })}
        onClose={onClose}
      />
    )
  }
  return (
    <ItemPicker
      title={t('pickSourcesTitle')}
      emptyText={t('pickSourcesEmpty')}
      items={sourceItems(data.sources, space.sourceIds)}
      onAdd={(ids) => onUpdate({ sourceIds: [...new Set([...space.sourceIds, ...ids])] })}
      onClose={onClose}
    />
  )
}

function without(ids: readonly number[], removed: readonly number[]): number[] {
  const gone = new Set(removed)
  return ids.filter((v) => !gone.has(v))
}

function reportItems(reports: readonly ReportSummaryV[], owned: readonly number[], locale: Locale): PickerItem[] {
  const taken = new Set(owned)
  return reports.slice(0, PICKER_REPORTS).flatMap((r) =>
    taken.has(r.id)
      ? []
      : [{ id: r.id, label: r.title ?? readableQuestion(r.question), meta: rowTimeOf(r.created_at, locale) }],
  )
}

function sourceItems(sources: readonly SourceV[], owned: readonly number[]): PickerItem[] {
  const taken = new Set(owned)
  return sources.flatMap((s) =>
    s.is_active && !taken.has(s.id) ? [{ id: s.id, label: s.title, meta: s.version_label }] : [],
  )
}

function NotFound() {
  const t = useTranslations(NS)
  return (
    <div className="flex min-h-full flex-col">
      <Toolbar crumb={t('crumb')} title={t('notFoundTitle')} more={false} />
      <SpaceMissing />
    </div>
  )
}
