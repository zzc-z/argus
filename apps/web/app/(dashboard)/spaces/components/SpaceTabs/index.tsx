'use client'

import type { Route } from 'next'
import Link from 'next/link'
import { useRef, useState, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'use-intl'

import { DatabaseGlyph, DocumentGlyph } from '@/components/shell/icons'
import { PILL_GHOST } from '@/components/shell/styles'
import type { ReportSummaryV } from '@/lib/api/reports'
import type { SourceV } from '@/lib/api/sources'
import { groupThreads, readableQuestion, type ResearchThread } from '@/lib/research/threads'

import { formatDuration } from '../../../explore/formatElapsed'
import { LibraryFileIcon } from '../../../library/components/LibraryFileIcon'
import { rowTimeOf } from '../../../reports/lib/dates'
import { SpaceRowsSkeleton } from '../SpaceDetailSkeleton'

/**
 * 空间详情页的「研究 / 资料」标签页。「结论」还没有数据来源，显示为不可用。
 *
 * 「移出」只把引用从空间里去掉，不删研究和资料本身。
 */
export interface SpaceTabsProps {
  /** null = 还在加载。 */
  reports: readonly ReportSummaryV[] | null
  sources: readonly SourceV[] | null
  onAddReports: () => void
  onAddSources: () => void
  onRemoveReports: (ids: number[]) => void
  onRemoveSource: (id: number) => void
}

type Tab = 'reports' | 'sources'

const TABS: readonly { value: Tab; label: 'tabReports' | 'tabSources' }[] = [
  { value: 'reports', label: 'tabReports' },
  { value: 'sources', label: 'tabSources' },
]
const NS = 'spaces.tabs'
const TAB =
  'relative bg-transparent px-3 pt-2 pb-2.5 text-[13.5px] text-body-secondary focus-visible:outline-2 focus-visible:outline-evidence aria-selected:font-medium aria-selected:text-title aria-selected:after:absolute aria-selected:after:right-3 aria-selected:after:-bottom-px aria-selected:after:left-3 aria-selected:after:h-0.5 aria-selected:after:rounded-sm aria-selected:after:bg-[var(--text-title)]'
const LIST = 'm-0 list-none rounded-card bg-surface p-1 shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-list)]'
const ROW =
  'flex items-center gap-3 rounded-row border-t-[0.5px] border-divider px-3 py-2.5 first:border-t-0 hover:bg-subtle'
const QUIET_BUTTON =
  'shrink-0 rounded-pill bg-muted px-2.5 py-1 text-[12px] text-control focus-visible:outline-2 focus-visible:outline-evidence'

export function SpaceTabs(props: SpaceTabsProps) {
  const t = useTranslations(NS)
  const [tab, setTab] = useState<Tab>('reports')
  const counts: Record<Tab, number | undefined> = {
    reports: props.reports?.length,
    sources: props.sources?.length,
  }

  return (
    <section aria-label={t('label')}>
      <TabList tab={tab} counts={counts} onChange={setTab} />
      <div role="tabpanel" id={`space-panel-${tab}`} aria-labelledby={`space-tab-${tab}`}>
        {tab === 'reports' ? (
          <Panel addLabel={t('addReports')} onAdd={props.onAddReports} empty={props.reports?.length === 0}>
            <ReportRows reports={props.reports} onAdd={props.onAddReports} onRemove={props.onRemoveReports} />
          </Panel>
        ) : (
          <Panel addLabel={t('addSources')} onAdd={props.onAddSources} empty={props.sources?.length === 0}>
            <SourceRows sources={props.sources} onAdd={props.onAddSources} onRemove={props.onRemoveSource} />
          </Panel>
        )}
      </div>
    </section>
  )
}

function TabList({
  tab,
  counts,
  onChange,
}: {
  tab: Tab
  counts: Record<Tab, number | undefined>
  onChange: (tab: Tab) => void
}) {
  const t = useTranslations(NS)
  const listRef = useRef<HTMLDivElement>(null)
  // 只有两个可用标签：左右方向键都是切到另一个，焦点跟着走。
  const switchByKey = (key: string) => {
    if (key !== 'ArrowLeft' && key !== 'ArrowRight') return
    const next: Tab = tab === 'reports' ? 'sources' : 'reports'
    onChange(next)
    listRef.current?.querySelector<HTMLButtonElement>(`#space-tab-${next}`)?.focus()
  }

  return (
    <div ref={listRef} role="tablist" aria-label={t('label')} className="mb-2 flex gap-0.5 border-b-[0.5px] border-divider">
      {TABS.map((item) => (
        <button
          key={item.value}
          type="button"
          role="tab"
          id={`space-tab-${item.value}`}
          aria-controls={`space-panel-${item.value}`}
          aria-selected={tab === item.value}
          tabIndex={tab === item.value ? 0 : -1}
          onClick={() => onChange(item.value)}
          onKeyDown={(e) => switchByKey(e.key)}
          className={TAB}
        >
          {t(item.label)}
          <span className="ml-1 font-normal text-body-tertiary">{counts[item.value]}</span>
        </button>
      ))}
      <button type="button" role="tab" aria-selected="false" disabled className={`${TAB} text-disabled`}>
        {t('tabConclusions')}
        <small className="ml-1 text-[11px] text-body-tertiary">{t('comingSoon')}</small>
      </button>
    </div>
  )
}

/** 右上角的添加按钮只在有内容时出现；空的时候按钮在虚线框里。 */
function Panel({
  addLabel,
  onAdd,
  empty,
  children,
}: {
  addLabel: string
  onAdd: () => void
  empty: boolean
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-2">
      {empty ? null : (
        <button type="button" onClick={onAdd} className={`${QUIET_BUTTON} self-end`}>
          {addLabel}
        </button>
      )}
      {children}
    </div>
  )
}

function ReportRows({
  reports,
  onAdd,
  onRemove,
}: {
  reports: readonly ReportSummaryV[] | null
  onAdd: () => void
  onRemove: (ids: number[]) => void
}) {
  const t = useTranslations(NS)
  if (!reports) return <SpaceRowsSkeleton label={t('loadingReports')} />
  if (reports.length === 0) {
    return (
      <InlineEmpty
        icon={<DocumentGlyph />}
        title={t('reportsEmptyTitle')}
        text={t('reportsEmptyText')}
        actionLabel={t('addReports')}
        onAction={onAdd}
      />
    )
  }
  return (
    <ul className={LIST}>
      {groupThreads(reports).map((thread) => (
        <ThreadRow key={thread.key} thread={thread} onRemove={onRemove} />
      ))}
    </ul>
  )
}

function ThreadRow({ thread, onRemove }: { thread: ResearchThread; onRemove: (ids: number[]) => void }) {
  const t = useTranslations(NS)
  const locale = useLocale()
  const [latest] = thread.rounds
  if (!latest) return null
  const { report } = latest
  return (
    <li className={ROW}>
      <Link
        href={`/report/${report.id}` as Route}
        aria-label={report.title ?? readableQuestion(report.question)}
        className="min-w-0 flex-1 no-underline"
      >
        <span className="block truncate text-[14px] font-semibold text-title">{thread.root}</span>
        <span className="mt-0.5 flex gap-2 text-[12px] text-body-tertiary">
          {thread.rounds.length > 1 ? <span>{t('rounds', { count: thread.rounds.length })}</span> : null}
          <span>{t('citations', { count: report.citation_count })}</span>
          <span>{formatDuration(report.elapsed_ms, locale)}</span>
          {report.truncated ? <span className="text-caution">{t('truncated')}</span> : null}
        </span>
      </Link>
      <time dateTime={report.created_at} className="w-[64px] shrink-0 text-right text-[12.5px] text-body-tertiary">
        {rowTimeOf(report.created_at, locale)}
      </time>
      <button
        type="button"
        aria-label={t('removeLabel', { title: thread.root })}
        onClick={() => onRemove(thread.rounds.map((r) => r.report.id))}
        className={QUIET_BUTTON}
      >
        {t('remove')}
      </button>
    </li>
  )
}

function SourceRows({
  sources,
  onAdd,
  onRemove,
}: {
  sources: readonly SourceV[] | null
  onAdd: () => void
  onRemove: (id: number) => void
}) {
  const t = useTranslations(NS)
  if (!sources) return <SpaceRowsSkeleton label={t('loadingSources')} />
  if (sources.length === 0) {
    return (
      <InlineEmpty
        icon={<DatabaseGlyph />}
        title={t('sourcesEmptyTitle')}
        text={t('sourcesEmptyText')}
        actionLabel={t('addFromLibrary')}
        onAction={onAdd}
      />
    )
  }
  return (
    <ul className={LIST}>
      {sources.map((s) => (
        <li key={s.id} className={ROW}>
          <LibraryFileIcon source={s} />
          <span className="min-w-0 flex-1 truncate text-[14px] text-title">
            {s.title} <span className="text-body-tertiary">{s.version_label}</span>
          </span>
          <span className="shrink-0 text-[12px] text-body-tertiary">{t('citedTimes', { count: s.citation_count })}</span>
          <button
            type="button"
            aria-label={t('removeLabel', { title: s.title })}
            onClick={() => onRemove(s.id)}
            className={QUIET_BUTTON}
          >
            {t('remove')}
          </button>
        </li>
      ))}
    </ul>
  )
}

/** 标签页里的行内空状态：虚线框 + 图标 + 一句说明 + 按钮，不占满屏。 */
function InlineEmpty({
  icon,
  title,
  text,
  actionLabel,
  onAction,
}: {
  icon: ReactNode
  title: string
  text: string
  actionLabel: string
  onAction: () => void
}) {
  return (
    <div className="flex items-center gap-4 rounded-card border-[1.5px] border-dashed border-strong bg-surface/50 px-5 py-[18px]">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[12px] bg-surface text-body-secondary shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-list)]">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="m-0 text-[14px] font-semibold text-title">{title}</p>
        <p className="mt-[3px] mb-0 text-[12.5px] leading-[19px] text-body-secondary">{text}</p>
      </div>
      <button type="button" onClick={onAction} className={`${PILL_GHOST} ml-auto`}>
        {actionLabel}
      </button>
    </div>
  )
}
