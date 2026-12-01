'use client'

/**
 * 研究空间列表 —— `/spaces`（`?new=1` 打开时直接展开新建表单）。
 *
 * 设计稿：`docs/design/proposals/new-modules.html` 的「研究空间」画板（2026-11-29 评审通过）；
 * 空状态与搜索无结果见 `docs/design/proposals/empty-states.html`。
 * 空间目前只存在浏览器本地（`lib/research/spaces.ts`，后端见 `docs/TODO-backend.md` BE-9）。
 */

import { Plus } from 'lucide-react'
import { m } from 'motion/react'
import type { Route } from 'next'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useState, type ReactNode } from 'react'
import { useTranslations } from 'use-intl'

import { NoHit } from '@/components/argus'
import { Toolbar } from '@/components/shell'
import { useUser } from '@/lib/auth'
import { staggerContainer } from '@/lib/motion'
import { brokenKey, useSpaces, type Space } from '@/lib/research/spaces'

import { NewSpaceForm } from './components/NewSpaceForm'
import { SpaceCard } from './components/SpaceCard'
import { SpacesEmpty } from './components/SpacesEmpty'
import { itemsOfSpace, useSpaceData, type SpaceData } from './lib/useSpaceData'

/** 空间名称的长度上限（与新建表单一致）。 */
const NAME_MAX = 60
const NS = 'spaces.list'

type CreateInput = { name: string; description: string }

export default function SpacesPage() {
  // useSearchParams 要求在 Suspense 边界内，否则整条路由无法静态预渲染。
  return (
    <Suspense fallback={null}>
      <SpacesScreen />
    </Suspense>
  )
}

function SpacesScreen() {
  const { user } = useUser()
  const { spaces, damaged, createSpace, removeSpace } = useSpaces(user?.id)
  const { data, errorText } = useSpaceData()
  const router = useRouter()
  const t = useTranslations(NS)
  const wantsNew = useSearchParams().get('new') === '1'
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(wantsNew)
  const empty = spaces.length === 0

  const create = (input: CreateInput) => {
    const id = createSpace(input)
    if (id) router.push(`/spaces/${id}` as Route)
  }
  const form = creating ? <NewSpaceForm onCreate={create} onCancel={() => setCreating(false)} /> : null

  return (
    <div className="flex min-h-full flex-col">
      <Toolbar
        title={t('title')}
        search={!empty}
        searchPlaceholder={t('searchPlaceholder')}
        onSearch={setQuery}
        addLabel={empty ? '' : t('create')}
        onAdd={() => setCreating(true)}
      />
      <div className="px-10 pt-1 pb-12">
        <div className="mx-auto w-full max-w-[1040px]">
          <Alerts brokenAt={damaged && user ? brokenKey(user.id) : null} errorText={errorText} />
          {empty && form ? <div className="mx-auto mt-16 flex w-[360px]">{form}</div> : null}
          {empty && !form ? <SpacesEmpty onCreate={() => setCreating(true)} /> : null}
          {empty ? null : (
            <SpaceList
              spaces={spaces}
              query={query.trim()}
              data={data}
              form={form}
              onCreate={create}
              onStartCreate={() => setCreating(true)}
              onRemove={removeSpace}
            />
          )}
        </div>
      </div>
    </div>
  )
}

function Alerts({ brokenAt, errorText }: { brokenAt: string | null; errorText: string | null }) {
  const t = useTranslations(NS)
  return (
    <>
      {brokenAt ? (
        <p role="alert" className="mt-0 mb-3 text-[13px] text-caution">
          {t('damaged', { brokenAt })}
        </p>
      ) : null}
      {errorText ? (
        <p role="alert" className="mt-0 mb-3 text-[13px] text-caution">
          {errorText}
        </p>
      ) : null}
    </>
  )
}

/** 有空间时的列表；搜索没有结果时换成一行说明 + 用关键词新建。 */
function SpaceList({
  spaces,
  query,
  data,
  form,
  onCreate,
  onStartCreate,
  onRemove,
}: {
  spaces: readonly Space[]
  query: string
  data: SpaceData | null
  /** 展开中的新建表单；null = 显示虚线的「新建空间」卡。 */
  form: ReactNode
  onCreate: (input: CreateInput) => void
  onStartCreate: () => void
  onRemove: (id: string) => void
}) {
  const t = useTranslations(NS)
  const matched = matching(spaces, query)
  if (matched.length === 0 && !form) return <NoMatch query={query} onCreate={onCreate} />

  return (
    <>
      <div className="mt-2 mb-3 flex items-baseline gap-2.5">
        <h1 className="m-0 text-[19px] font-semibold text-title">{t('heading')}</h1>
        <p className="m-0 text-[13px] text-body-tertiary">{t('subheading')}</p>
      </div>
      <m.ul
        variants={staggerContainer}
        initial="hidden"
        animate="visible"
        className="m-0 grid list-none grid-cols-3 gap-3.5 p-0"
      >
        {matched.map((space) => (
          <SpaceCard key={space.id} space={space} counts={countsOf(data, space)} onRemove={onRemove} />
        ))}
        <li className="flex">{form ?? <NewSpaceCard onClick={onStartCreate} />}</li>
      </m.ul>
      <p className="mt-6 mb-0 text-[12px] text-body-tertiary">
        {t('localNote')}
      </p>
    </>
  )
}

function NoMatch({ query, onCreate }: { query: string; onCreate: (input: CreateInput) => void }) {
  const t = useTranslations(NS)
  return (
    <div className="mt-[90px]">
      <NoHit title={t('noMatchTitle', { query })} hint={t('noMatchHint')}>
        <button
          type="button"
          onClick={() => onCreate({ name: query.slice(0, NAME_MAX), description: '' })}
          className="mt-3 bg-transparent text-[13px] text-evidence-text focus-visible:outline-2 focus-visible:outline-evidence"
        >
          {t('createNamed', { query })}
        </button>
      </NoHit>
    </div>
  )
}

function NewSpaceCard({ onClick }: { onClick: () => void }) {
  const t = useTranslations(NS)
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[196px] w-full flex-col items-center justify-center gap-1.5 rounded-card border-[1.5px] border-dashed border-strong bg-transparent text-[13px] text-body-secondary transition-colors hover:border-body-tertiary hover:text-title focus-visible:outline-2 focus-visible:outline-evidence"
    >
      <Plus size={18} strokeWidth={1.8} aria-hidden="true" />
      {t('create')}
    </button>
  )
}

function countsOf(data: SpaceData | null, space: Space): { reports: number; sources: number } | null {
  if (!data) return null
  const { reports, sources } = itemsOfSpace(data, space)
  return { reports: reports.length, sources: sources.length }
}

function matching(spaces: readonly Space[], query: string): readonly Space[] {
  const q = query.toLowerCase()
  if (!q) return spaces
  return spaces.filter((s) => `${s.name}\n${s.description}`.toLowerCase().includes(q))
}
