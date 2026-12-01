'use client'

import { useState } from 'react'
import { useTranslations } from 'use-intl'

import { SourceIcon } from '@/components/argus/SourceIcon'
import type { ReferenceV } from '@/lib/api/sse'
import { safeHttpUrl } from '@/lib/safeUrl'

import { ChevronDownIcon, WarnIcon } from '../../icons'
import { citationsByAppearance, displayUrl, iconSpecOf, isPublicSource } from '../../sources'
import type { DoubtInfo } from '../ReportBody'
import { CitationNameLink } from '../SourcePopover'

/**
 * 报告末尾的来源清单。
 *
 * 视觉规格来自 `docs/design/handoff/screens/research/ResearchDone.dc.html` 的
 * 「来源清单」一节：白底列表，每行是「角标编号 / 来源图标 / 标题 + 副标题 /
 * 公开网络或你的资料 / 打开原文」，默认只露前几行，其余折叠。
 *
 * 一行 = 一处引用（不是一份资料）：画板里每行的编号就是正文角标号，
 * 副标题写到页码。与进度卡「N 处引用」的口径一致。
 */

/** 折叠时露出的行数（画板露 3 行）。 */
const VISIBLE_ROWS = 3

const NAMESPACE = 'research.sourceList'

type SourceListTranslator = ReturnType<typeof useTranslations<typeof NAMESPACE>>

export interface SourceListProps {
  /** 正文，用来按角标首次出现的顺序排。 */
  text: string
  citations: ReferenceV[]
  /** 存疑角标编号 → 理由与条数。 */
  doubtful: ReadonlyMap<number, DoubtInfo>
  /**
   * 用户资料没有 URL，「打开原文」改为打开右侧原文抽屉。
   * 不传（报告详情页没有那个抽屉）= 用户资料行不显示「打开原文」。
   */
  onSelectCitation?: (reference: ReferenceV) => void
}

export function SourceList({ text, citations, doubtful, onSelectCitation }: SourceListProps) {
  const t = useTranslations(NAMESPACE)
  const [expanded, setExpanded] = useState(false)
  if (citations.length === 0) return null

  const ordered = citationsByAppearance(text, citations)
  const hidden = ordered.length - VISIBLE_ROWS
  const rows = expanded || hidden <= 0 ? ordered : ordered.slice(0, VISIBLE_ROWS)

  return (
    <section aria-labelledby="report-sources" className="mt-[30px]">
      <div className="flex items-baseline gap-2.5 px-0.5 pb-2.5">
        <h2
          id="report-sources"
          className="m-0 text-[19px] leading-7 font-semibold tracking-[-0.01em] text-title"
        >
          {t('title')}
        </h2>
        <span className="text-[12.5px] text-body-secondary">
          {t('subtitle', { count: ordered.length })}
        </span>
      </div>
      <ol className="m-0 list-none rounded-card bg-surface p-1 shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-list)]">
        {rows.map((citation, index) => (
          <SourceRow
            key={citation.n}
            citation={citation}
            doubtCount={doubtful.get(citation.n)?.count ?? 0}
            divided={index > 0}
            onSelect={onSelectCitation}
          />
        ))}
        {hidden > 0 ? (
          <li className="border-t-[0.5px] border-divider">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((prev) => !prev)}
              className="flex h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-row border-0 bg-transparent text-[13px] text-control hover:bg-muted"
            >
              {expanded ? t('collapse') : t('expand', { count: hidden })}
              <span className={`flex transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}>
                <ChevronDownIcon size={13} strokeWidth={2.2} />
              </span>
            </button>
          </li>
        ) : null}
      </ol>
    </section>
  )
}

function SourceRow({
  citation,
  doubtCount,
  divided,
  onSelect,
}: {
  citation: ReferenceV
  doubtCount: number
  divided: boolean
  onSelect: ((reference: ReferenceV) => void) | undefined
}) {
  const t = useTranslations(NAMESPACE)
  const publicSource = isPublicSource(citation)
  const spec = iconSpecOf(citation)

  return (
    <li
      className={`flex items-center gap-3 px-3 py-2.5 ${divided ? 'border-t-[0.5px] border-divider' : ''}`}
    >
      <span className="flex h-5 w-5 flex-none items-center justify-center rounded-[6px] bg-evidence-tint text-[11px] font-semibold text-evidence-text">
        {citation.n}
      </span>
      {/* 画板：品牌方块 22px，文件纸张图标 24px 高 */}
      <SourceIcon {...spec} size={spec.sourceType ? 24 : 22} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-semibold text-title">
          <CitationNameLink citation={citation} text={citation.title} />
        </span>
        <span className="flex items-center gap-2 text-[12.5px] text-body-secondary">
          <span className="truncate">{subtitleOf(citation, t)}</span>
          {doubtCount > 0 ? (
            <span className="inline-flex shrink-0 items-center gap-1 text-caution">
              <WarnIcon size={11} strokeWidth={2.4} />{t('doubtful', { count: doubtCount })}
            </span>
          ) : null}
        </span>
      </span>
      {/* 画板此处配色与悬停来源卡相反：清单里「你的资料」是绿、「公开网络」是灰 */}
      <span
        className={`shrink-0 rounded-pill px-2 text-[12px] leading-[21px] ${
          publicSource ? 'bg-muted text-body-secondary' : 'bg-evidence-tint text-evidence-text'
        }`}
      >
        {publicSource ? t('publicWeb') : t('yourDocuments')}
      </span>
      <OpenAction citation={citation} onSelect={onSelect} />
    </li>
  )
}

/** 公开来源链到原网页（URL 不安全就不显示）；用户资料没有 URL，有抽屉时打开抽屉，没有就不显示。 */
function OpenAction({
  citation,
  onSelect,
}: {
  citation: ReferenceV
  onSelect: ((reference: ReferenceV) => void) | undefined
}) {
  const t = useTranslations(NAMESPACE)
  if (isPublicSource(citation)) {
    // URL 来自联网搜索，只放行 http(s)；不合格就不渲染链接（F9）。
    const href = safeHttpUrl(citation.url)
    if (!href) return null
    return (
      <a
        href={href}
        target="_blank"
        rel="noreferrer noopener"
        className="text-[12.5px] whitespace-nowrap text-title no-underline hover:underline"
      >
        {t('openOriginalExternal')}
      </a>
    )
  }
  if (!onSelect) return null
  return (
    <button
      type="button"
      onClick={() => onSelect(citation)}
      className="cursor-pointer border-0 bg-transparent p-0 text-[12.5px] whitespace-nowrap text-title hover:underline"
    >
      {t('openOriginal')}
    </button>
  )
}

/** 副标题：公开来源写站点 + 路径；用户资料写页码（无页码退回段落）与版本。 */
function subtitleOf(citation: ReferenceV, t: SourceListTranslator): string {
  if (isPublicSource(citation)) return displayUrl(citation.url ?? '')
  const where =
    citation.page != null ? t('page', { page: citation.page }) : t('paragraph', { index: citation.chunk_index + 1 })
  return citation.version_label ? t('versionWhere', { version: citation.version_label, where }) : where
}
