'use client'

import { X } from 'lucide-react'
import { m } from 'motion/react'
import type { Route } from 'next'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'use-intl'

import { FOCUS_RING, HOVER_BG } from '@/components/shell/styles'
import { formatMonthDaySpaced } from '@/lib/format/date'

import { KIND_DOT, KIND_LABEL_KEY, type GraphData, type GraphNode } from '../../lib/build'

/**
 * 图谱右侧的节点详情抽屉。
 *
 * 设计稿：`docs/design/proposals/new-modules.html` 的 `.g-detail`。设计稿里的结论摘录、
 * 所属空间和「只看它的关系」不在本期范围。滑入动效由页面的 `AnimatePresence` 驱动。
 */
export interface GraphDetailProps {
  node: GraphNode
  data: GraphData
  /** 画布上当前可见的节点：被筛掉的邻居列出来但不能点（点了也定位不到）。 */
  visible: ReadonlySet<string>
  onSelect: (id: string) => void
  onClose: () => void
}

interface Related {
  node: GraphNode
  weight: number
}

const NS = 'graph.detail'
const CHIP = 'inline-flex h-6 items-center rounded-pill px-2.5 text-[12px] whitespace-nowrap'
const ACTION =
  'mt-auto flex h-9 shrink-0 items-center justify-center rounded-pill bg-btn-primary px-4 text-[13.5px] font-medium text-btn-primary-text no-underline shadow-btn-primary'

export function GraphDetail({ node, data, visible, onSelect, onClose }: GraphDetailProps) {
  const t = useTranslations(NS)
  const tGraph = useTranslations('graph')
  const locale = useLocale()
  const related = relatedOf(data, node.id)
  return (
    <m.aside
      aria-label={t('label')}
      aria-live="polite"
      initial={{ x: 340, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 340, opacity: 0 }}
      transition={{ duration: 0.28, ease: [0.34, 1.56, 0.64, 1] }}
      className="absolute top-3 right-3 bottom-3 flex w-80 flex-col gap-3 overflow-y-auto rounded-card bg-glass p-4 shadow-glass backdrop-blur-[30px]"
    >
      <button
        type="button"
        aria-label={t('close')}
        onClick={onClose}
        className={`absolute top-2.5 right-2.5 grid h-[26px] w-[26px] place-items-center rounded-[7px] bg-transparent text-body-secondary ${HOVER_BG} ${FOCUS_RING}`}
      >
        <X size={14} strokeWidth={2} aria-hidden="true" />
      </button>
      <p className="m-0 flex items-center gap-[7px] text-[12px] text-body-secondary">
        <span aria-hidden="true" className={`h-[9px] w-[9px] rounded-full ${KIND_DOT[node.kind]}`} />
        {tGraph(KIND_LABEL_KEY[node.kind])}
      </p>
      <h2 className="m-0 pr-5 text-[16px] leading-6 font-semibold break-words text-title">{node.label}</h2>

      {node.kind === 'research' ? (
        <>
          <div className="flex flex-wrap gap-1.5">
            <Chip>{t('citations', { count: node.weight })}</Chip>
            <Chip>{t('sources', { count: related.length })}</Chip>
          </div>
          <RelatedList title={t('citedSources')} items={related} visible={visible} onSelect={onSelect} />
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            {related.length > 0 ? (
              <Chip tone="evidence">{t('citedBy', { count: related.length })}</Chip>
            ) : (
              <Chip>{t('notCited')}</Chip>
            )}
          </div>
          {node.createdAt ? (
            <p className="m-0 text-[13px] text-body-secondary">
              {t(node.kind === 'web' ? 'registeredAt' : 'uploadedAt', { date: formatMonthDaySpaced(node.createdAt, locale) })}
            </p>
          ) : null}
          <RelatedList title={t('citingResearch')} items={related} visible={visible} onSelect={onSelect} />
        </>
      )}

      <PrimaryAction node={node} />
    </m.aside>
  )
}

function Chip({ tone, children }: { tone?: 'evidence'; children: ReactNode }) {
  const color = tone === 'evidence' ? 'bg-evidence-tint text-evidence-text' : 'bg-muted text-body-secondary'
  return <span className={`${CHIP} ${color}`}>{children}</span>
}

function RelatedList({
  title,
  items,
  visible,
  onSelect,
}: {
  title: string
  items: readonly Related[]
  visible: ReadonlySet<string>
  onSelect: (id: string) => void
}) {
  const t = useTranslations(NS)
  if (items.length === 0) return null
  return (
    <section aria-label={title}>
      <h3 className="mt-1 mb-1 text-[12px] font-medium text-body-tertiary">{title}</h3>
      <ul className="m-0 list-none p-0">
        {items.map(({ node, weight }) => (
          <li key={node.id}>
            <button
              type="button"
              disabled={!visible.has(node.id)}
              onClick={() => onSelect(node.id)}
              className={`flex w-full items-center gap-2 rounded-[9px] bg-transparent px-2 py-[7px] text-left text-[13px] text-title disabled:text-disabled ${HOVER_BG} ${FOCUS_RING}`}
            >
              <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${KIND_DOT[node.kind]}`} />
              <span className="truncate">{node.label}</span>
              <span className="ml-auto shrink-0 text-[12px] text-body-tertiary tabular-nums">{t('weight', { count: weight })}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function PrimaryAction({ node }: { node: GraphNode }) {
  const t = useTranslations(NS)
  if (node.kind === 'research') {
    return (
      <Link href={`/report/${node.reportId}` as Route} className={ACTION}>
        {t('openReport')}
      </Link>
    )
  }
  if (node.kind === 'mine') {
    return (
      <Link href={'/library' as Route} className={ACTION}>
        {t('viewInLibrary')}
      </Link>
    )
  }
  // 公开来源的地址来自联网搜索结果，只放行 http / https。
  if (!node.url || !/^https?:\/\//i.test(node.url)) return null
  return (
    <a href={node.url} target="_blank" rel="noreferrer noopener" className={ACTION}>
      {t('openOriginal')}
    </a>
  )
}

/** 与这个节点直接相连的节点，引用多的在前。 */
function relatedOf(data: GraphData, id: string): Related[] {
  const byId = new Map(data.nodes.map((n) => [n.id, n]))
  return data.links
    .flatMap((l) => {
      if (l.source !== id && l.target !== id) return []
      const other = byId.get(l.source === id ? l.target : l.source)
      return other ? [{ node: other, weight: l.weight }] : []
    })
    .toSorted((a, b) => b.weight - a.weight)
}

