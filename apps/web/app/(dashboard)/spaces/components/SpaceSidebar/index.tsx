'use client'

import { Plus } from 'lucide-react'
import type { Route } from 'next'
import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { useTranslations } from 'use-intl'

import type { SourceV } from '@/lib/api/sources'
import type { Space } from '@/lib/research/spaces'

import { LibraryFileIcon } from '../../../library/components/LibraryFileIcon'
import { SpaceSourcesSkeleton } from '../SpaceDetailSkeleton'

/**
 * 空间详情页右栏：研究要求、空间资料、知识图谱入口。
 *
 * 研究要求目前只做记录——自动带进研究要等后端（`docs/TODO-backend.md` BE-9）。
 */
export interface SpaceSidebarProps {
  space: Space
  /** null = 还在加载。 */
  sources: readonly SourceV[] | null
  /** 空间里既没有研究也没有资料。 */
  empty: boolean
  onSaveInstructions: (instructions: string) => void
  onAddSources: () => void
}

/** 右栏最多列几份资料。 */
const SOURCE_PREVIEW = 5
const NS = 'spaces.sidebar'
const SIDE_BUTTON =
  'ml-auto rounded-md bg-transparent px-1.5 py-0.5 text-[12px] font-normal text-body-secondary no-underline hover:bg-muted hover:text-title focus-visible:outline-2 focus-visible:outline-evidence'

export function SpaceSidebar({ space, sources, empty, onSaveInstructions, onAddSources }: SpaceSidebarProps) {
  const t = useTranslations(NS)
  return (
    <aside aria-label={t('label')} className="flex flex-col gap-3.5">
      <Instructions value={space.instructions} onSave={onSaveInstructions} />
      <SourceCard sources={sources} onAdd={onAddSources} />
      <Card title={t('graphTitle')}>
        {empty ? (
          <p className="m-0 text-[12.5px] leading-5 text-body-tertiary">{t('graphEmpty')}</p>
        ) : (
          <Link
            href={`/graph?space=${encodeURIComponent(space.id)}` as Route}
            className="flex h-9 items-center justify-center rounded-pill bg-muted text-[13px] text-control no-underline focus-visible:outline-2 focus-visible:outline-evidence"
          >
            {t('openInGraph')}
          </Link>
        )}
      </Card>
    </aside>
  )
}

function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="rounded-card bg-surface px-4 py-3.5 shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-list)]"
    >
      <header className="mb-2 flex items-center">
        <h2 className="m-0 text-[13px] font-semibold text-title">{title}</h2>
        {action}
      </header>
      {children}
    </section>
  )
}

function Instructions({ value, onSave }: { value: string; onSave: (value: string) => void }) {
  /** null = 没在编辑。 */
  const [draft, setDraft] = useState<string | null>(null)
  const t = useTranslations(NS)

  return (
    <Card
      title={t('instructionsTitle')}
      action={
        draft === null ? (
          <button type="button" onClick={() => setDraft(value)} className={SIDE_BUTTON}>
            {t('edit')}
          </button>
        ) : null
      }
    >
      {draft === null ? (
        <p
          className={`m-0 text-[13px] leading-[21px] break-words whitespace-pre-wrap ${value ? 'text-body' : 'text-body-tertiary'}`}
        >
          {value || t('instructionsPlaceholder')}
        </p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            onSave(draft.trim())
            setDraft(null)
          }}
          className="flex flex-col gap-2"
        >
          <textarea
            rows={5}
            maxLength={2000}
            aria-label={t('instructionsTitle')}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="w-full resize-y rounded-lg border-0 bg-subtle px-2.5 py-1.5 text-[13px] leading-[21px] text-title shadow-[inset_0_0_0_0.5px_var(--ring)] outline-none focus-visible:ring-2 focus-visible:ring-evidence"
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="h-7 rounded-pill bg-muted px-3 text-[12.5px] text-control focus-visible:outline-2 focus-visible:outline-evidence"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              className="h-7 rounded-pill bg-btn-primary px-3 text-[12.5px] font-medium text-btn-primary-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-evidence"
            >
              {t('save')}
            </button>
          </div>
        </form>
      )}
      <p className="mt-2.5 mb-0 text-[12px] text-body-tertiary">{t('instructionsSoon')}</p>
    </Card>
  )
}

/** 空间资料：前几份 + 总数；一份都没有时给虚线的添加按钮。 */
function SourceCard({ sources, onAdd }: { sources: readonly SourceV[] | null; onAdd: () => void }) {
  const t = useTranslations(NS)
  const none = sources?.length === 0
  return (
    <Card
      title={t('sourcesTitle')}
      action={
        none ? (
          <span className="ml-auto text-[12px] text-body-secondary">{t('noSources')}</span>
        ) : (
          <button type="button" onClick={onAdd} className={SIDE_BUTTON}>
            {t('add')}
          </button>
        )
      }
    >
      {none ? (
        <>
          <p className="m-0 text-[12.5px] leading-5 text-body-tertiary">{t('sourcesEmpty')}</p>
          <button
            type="button"
            onClick={onAdd}
            className="mt-2.5 flex h-8 w-full items-center justify-center gap-1.5 rounded-[9px] border-[1.5px] border-dashed border-strong bg-transparent text-[12.5px] text-body-secondary hover:text-title focus-visible:outline-2 focus-visible:outline-evidence"
          >
            <Plus size={13} strokeWidth={2} aria-hidden="true" />
            {t('addFromLibrary')}
          </button>
        </>
      ) : (
        <SourceListPreview sources={sources} />
      )}
    </Card>
  )
}

/**
 * 侧栏「资料」卡里的前几条。
 *
 * **不叫 `SourcePreview`**：那个名字已经是 `components/argus/SourcePreview`
 * （资料全文预览抽屉）了，同名不同物会让人以为这里也是那个抽屉。
 */
function SourceListPreview({ sources }: { sources: readonly SourceV[] | null }) {
  // 骨架与整页骨架画的是同一份（`SpaceDetailSkeleton` 的 `SpaceSourcesSkeleton`），
  // 不用一行字——那会让这一小块与旁边的骨架不像同一个页面。
  const t = useTranslations(NS)
  if (!sources) return <SpaceSourcesSkeleton />
  return (
    <>
      <ul className="m-0 list-none p-0">
        {sources.slice(0, SOURCE_PREVIEW).map((s) => (
          <li key={s.id} className="flex items-center gap-[9px] py-1.5 text-[13px] text-title">
            <LibraryFileIcon source={s} />
            <span className="min-w-0 flex-1 truncate">{s.title}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1.5 mb-0 text-[12px] text-body-tertiary">{t('total', { count: sources.length })}</p>
    </>
  )
}
