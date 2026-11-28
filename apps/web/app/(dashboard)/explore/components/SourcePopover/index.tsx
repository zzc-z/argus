'use client'

import { SourceIcon } from '@/components/argus/SourceIcon'
import type { ReferenceV } from '@/lib/api/sse'

import { WarnIcon } from '../../icons'
import { displayHostOf, iconSpecOf, isPublicSource } from '../../sources'

/**
 * 引用角标悬停时弹出的来源卡。
 *
 * 视觉规格来自设计稿 `docs/design/handoff/screens/research/MacV3.dc.html`：
 * 356px 宽的玻璃卡，上下结构是「来源行 / 标题 / 带绿色左线的原文 / 打开原文」。
 * 定位与顶部小三角由 `CitationBadge` 负责，这里只画卡片本体。
 *
 * 存疑引用（`doubtReason` 有值）换成 `ResearchDone.dc.html` 的存疑卡：
 * 琥珀色「这处引用存疑」+ 出处 + 后端给的理由，不再显示原文。
 *
 * ## 为什么原文要真的拉
 *
 * 角标本身带 120 字的 `excerpt`（后端截断），但设计稿的卡里那句带绿线的
 * 引文是**完整的原文片段**。用户点角标是为了核对「这句话到底有没有出处」
 * ——截断的 120 字够不着结论。所以原文由页面按 `chunk_id` 拉，
 * 拉不到时退回 excerpt 并说明。
 */

export interface SourcePopoverProps {
  /** 引用条目。 */
  citation: ReferenceV
  /** 正在拉原文。 */
  loading?: boolean
  /** 拉到的原文正文。没有时退回 excerpt。 */
  body?: string
  /** 拉原文失败的原因。 */
  error?: string
  /** 打开原文的链接。空 = 不显示这一行。 */
  href?: string
  /** 存疑理由。有值（含空串）= 画存疑卡。 */
  doubtReason?: string
}

/** 卡片外壳：画板的玻璃底、14px 圆角、14/16/12 内边距。 */
const CARD =
  'block box-border rounded-card bg-glass px-4 pt-3.5 pb-3 text-left text-[13px] leading-5 font-normal whitespace-normal text-title shadow-popover backdrop-blur-[30px] backdrop-saturate-[1.7]'

/**
 * 召回方式 → 画板的说法（「按语义和关键词匹配到」）。认不出的原样带出。
 *
 * 四档对应后端 `app/services/citation.py` 的 `_recall_label`（向量 / BM25 /
 * 向量+BM25）与 `app/services/web_sources.py` 的「网页搜索」（公开来源不是
 * 召回来的，是搜到的）。漏一档就漏一档——不补的话卡片底部直接透出内部术语。
 */
const RECALL_TEXT: Record<string, string> = {
  '向量+BM25': '按语义和关键词匹配到',
  向量: '按语义匹配到',
  BM25: '按关键词匹配到',
  网页搜索: '从公开网络搜到',
}

/** 存疑理由缺失时的说明（画板原文）。 */
const DOUBT_FALLBACK = '引用的原文没有直接支撑这句话。可以打开原文核对，或把这句改写得更谨慎。'

export function SourcePopover({
  citation,
  loading,
  body,
  error,
  href,
  doubtReason,
}: SourcePopoverProps) {
  if (doubtReason !== undefined) {
    return <DoubtCard citation={citation} reason={doubtReason} href={href} />
  }

  const quote = body ?? citation.excerpt
  const publicSource = isPublicSource(citation)

  return (
    <span role="tooltip" id={`cite-card-${citation.n}`} className={`${CARD} w-[356px]`}>
      <span className="flex items-center gap-2 text-[12px] text-body-secondary">
        <PopoverIcon citation={citation} />
        <span className="truncate">{headerLabel(citation)}</span>
        <span
          className={`ml-auto shrink-0 rounded-[6px] px-[7px] text-[12px] leading-5 ${
            publicSource ? 'bg-evidence-tint text-evidence-text' : 'bg-muted text-body-secondary'
          }`}
        >
          {publicSource ? '公开网络' : '你的资料'}
        </span>
      </span>

      <span className="mt-2 mb-1.5 block text-[14px] font-semibold">{titleLine(citation)}</span>

      {/* 原文限高：后端给的是整段切片（实测可达 800+ 字符），不限高的话
          卡片会顶出视口。完整内容去「打开原文」看。
          用 max-height 而不是 line-clamp——line-clamp 要求 display 是
          -webkit-box，这里是普通块级 span，clamp 不生效。 */}
      <span className="mt-1 block max-h-[120px] overflow-hidden border-l-2 border-evidence pl-2.5 text-control">
        {loading ? '正在取回原文…' : quote}
      </span>

      {error ? <span className="mt-1.5 block text-[12px] text-caution">{error}</span> : null}

      <span className="mt-2.5 flex items-center justify-between text-[12px] text-body-tertiary">
        <span>{RECALL_TEXT[citation.recall] ?? citation.recall}</span>
        {href ? <OpenLink href={href} /> : null}
      </span>
    </span>
  )
}

/** 存疑卡：这处引用没能在原文里找到支撑。 */
function DoubtCard({
  citation,
  reason,
  href,
}: {
  citation: ReferenceV
  reason: string
  href?: string
}) {
  const publicSource = isPublicSource(citation)
  const page = pageText(citation)

  return (
    <span role="tooltip" id={`cite-card-${citation.n}`} className={`${CARD} w-[360px]`}>
      <span className="flex items-center gap-2 text-[12px] font-semibold text-caution">
        <WarnIcon size={13} strokeWidth={2.4} />
        这处引用存疑
        <span className="ml-auto shrink-0 rounded-[6px] bg-evidence-tint px-[7px] text-[12px] leading-5 font-medium text-evidence-text">
          {publicSource ? '公开网络' : '你的资料'}
        </span>
      </span>

      <span className="mt-2 block text-[14px] font-semibold">
        {citation.title}
        {publicSource ? '' : `，${page}`}
      </span>
      <span className="mt-1 block text-control">{reason || DOUBT_FALLBACK}</span>

      {href ? (
        <span className="mt-2.5 flex justify-end text-[12px]">
          <OpenLink href={href} />
        </span>
      ) : null}
    </span>
  )
}

function OpenLink({ href }: { href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="text-title no-underline hover:underline"
    >
      打开原文 ↗
    </a>
  )
}

/**
 * 来源行的图标。画板里 GitHub / Qdrant 在卡里是 20px 的**圆**（进度卡与来源清单里是方块），
 * 文件是带折角的纸张图标，其余网页是灰球。
 */
function PopoverIcon({ citation }: { citation: ReferenceV }) {
  const spec = iconSpecOf(citation)
  if (spec.kind === 'github' || spec.kind === 'qdrant') {
    const bg = spec.kind === 'github' ? 'bg-source-github' : 'bg-source-qdrant'
    return (
      <span
        aria-hidden="true"
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[12px] leading-none font-semibold text-white ${bg}`}
      >
        {spec.kind === 'github' ? 'G' : 'Q'}
      </span>
    )
  }
  return <SourceIcon {...spec} size={20} />
}

/** 来源行文字：公开来源是站点，私有资料是文件名（带版本）。 */
function headerLabel(citation: ReferenceV): string {
  if (isPublicSource(citation)) return displayHostOf(citation.url ?? '')
  const version = citation.version_label ? ` ${citation.version_label}` : ''
  return `${citation.title}${version}`
}

/** 标题行：公开来源是网页标题；私有资料文件名已在来源行，这里写页码 / 段落。 */
function titleLine(citation: ReferenceV): string {
  return isPublicSource(citation) ? citation.title : pageText(citation)
}

/** 「第 4 页」；没有页码（纯文本 / Markdown）退回「第 N 段」。 */
function pageText(citation: ReferenceV): string {
  return citation.page != null ? `第 ${citation.page} 页` : `第 ${citation.chunk_index + 1} 段`
}
