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
        title="研究空间"
        search={!empty}
        searchPlaceholder="搜索空间"
        onSearch={setQuery}
        addLabel={empty ? '' : '新建空间'}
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
  return (
    <>
      {brokenAt ? (
        <p role="alert" className="mt-0 mb-3 text-[13px] text-caution">
          本地保存的空间数据有损坏，读不出来的部分没有显示。下次保存前，原内容会备份到浏览器存储的 {brokenAt}。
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
  const matched = matching(spaces, query)
  if (matched.length === 0 && !form) return <NoMatch query={query} onCreate={onCreate} />

  return (
    <>
      <div className="mt-2 mb-3 flex items-baseline gap-2.5">
        <h1 className="m-0 text-[19px] font-semibold text-title">你的研究空间</h1>
        <p className="m-0 text-[13px] text-body-tertiary">一个课题一个空间：研究、资料和研究要求放在一起</p>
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
        空间先保存在这台设备的浏览器里，换浏览器或清除缓存会丢失；同步到账户即将支持。
      </p>
    </>
  )
}

function NoMatch({ query, onCreate }: { query: string; onCreate: (input: CreateInput) => void }) {
  return (
    <div className="mt-[90px]">
      <NoHit title={`没有名称或说明包含「${query}」的空间`} hint="换个关键词试试，或者用这个名字新建一个空间。">
        <button
          type="button"
          onClick={() => onCreate({ name: query.slice(0, NAME_MAX), description: '' })}
          className="mt-3 bg-transparent text-[13px] text-evidence-text focus-visible:outline-2 focus-visible:outline-evidence"
        >
          新建「{query}」空间
        </button>
      </NoHit>
    </div>
  )
}

function NewSpaceCard({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[196px] w-full flex-col items-center justify-center gap-1.5 rounded-card border-[1.5px] border-dashed border-strong bg-transparent text-[13px] text-body-secondary transition-colors hover:border-body-tertiary hover:text-title focus-visible:outline-2 focus-visible:outline-evidence"
    >
      <Plus size={18} strokeWidth={1.8} aria-hidden="true" />
      新建空间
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
