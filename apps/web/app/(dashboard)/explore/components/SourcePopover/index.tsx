'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useLayoutEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'use-intl'

import { CitationHighlight } from '@/components/argus/CitationBadge'
import { FeedbackButtons, type FeedbackVote } from '@/components/argus/FeedbackButtons'
import { InlineTokens, MarkdownBlocks } from '@/components/argus/MarkdownBlocks'
import { occurrenceKeys } from '@/components/argus/MarkdownBlocks/keys'
import { SourceIcon } from '@/components/argus/SourceIcon'
import type { DoubtFixResultV } from '@/lib/api/reports'
import type { ReferenceV } from '@/lib/api/sse'
import { formatCalendarDate } from '@/lib/format/date'
import type { Locale } from '@/lib/i18n/config'
import { parseBlocks } from '@/lib/markdown/parse'
import { safeHttpUrl } from '@/lib/safeUrl'

import { WarnIcon } from '../../icons'
import { citationTargetOf, displayHostOf, iconSpecOf, isPublicSource } from '../../sources'
import { bestSupportScore, splitSentences, supportScore, termsOf, type Terms } from '../../supporting'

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
 *
 * ## 日期、标题链接、点赞点踩（画板 `MacV3.dc.html` 里都没有，按同一套语言补）
 *
 * - 日期在底部一行、召回方式后面：网页用 `published_at`（发布日期，BE-4，有才显示，
 *   不拿检索时间冒充），用户资料用 `uploaded_at`（上传时间）。
 * - 公开来源的标题是链接（经 `safeHttpUrl`，协议不是 http(s) 就退回纯文字）。
 * - 右上角点赞点踩；选中态由页面持有（卡片一收起就卸载），BE-5 未就绪，不落库。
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
  /** 打开原文的链接。空 / 不是 http(s) = 不显示这一行，标题也不做成链接。 */
  href?: string
  /** 存疑理由。有值（含空串）= 画存疑卡。 */
  doubtReason?: string
  /** 修正这一处存疑（BE-22）。不传 = 存疑卡不显示「修正这句」。 */
  onFixDoubt?: () => Promise<DoubtFixResultV>
  /** 当前的点赞点踩。不传 `onVote` 就不显示这组按钮。 */
  vote?: FeedbackVote | null
  onVote?: (next: FeedbackVote | null) => void
  /** 打开资料预览抽屉。不传就不显示「预览全文」（抽屉由 `ReportBody` 持有，卡片卸载后仍在）。 */
  onPreview?: () => void
  /** 报告里被引的那句话（纯文本）：原文里与它关键词重合最多的句子标绿。 */
  citedText?: string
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
// 键是后端下发的召回标签（数据，不翻译）；值是字典 research.sourcePopover.recall.* 的 key。
const RECALL_KEY: Record<string, 'hybrid' | 'vector' | 'bm25' | 'web'> = {
  '向量+BM25': 'hybrid',
  向量: 'vector',
  BM25: 'bm25',
  网页搜索: 'web',
}

const NAMESPACE = 'research.sourcePopover'

type PopoverTranslator = ReturnType<typeof useTranslations<typeof NAMESPACE>>

/**
 * 引文正文：按 Markdown 渲染，不是源码。
 *
 * 后端给的是**整段切片**（512 字左右），里面可能带着 `##` 小标题、`-` 列表、
 * `**粗体**`、`|` 表格。原样塞进卡片里用户看到的是一堆符号——卡片是给人读的，
 * 不是给人看源码的。渲染器与报告正文、预览抽屉共用（`MarkdownBlocks`），
 * 窄容器用 `compact`（标题与表格字号收一档）。
 *
 * **切片的边界会切断结构**：一段切片可能从表格中间开始，或在围栏代码块中间结束。
 * 表格被切断时 `parseBlocks` 认不出分隔行，整段退回普通段落（渲染出来是纯文本，
 * 不算坏）。围栏未收尾时，剩下的内容会被当成代码块——这是 Markdown 的正常行为，
 * 也与预览抽屉一致（那里同样按整页解析）。
 */
function QuoteBody({ text, citedText }: { text: string; citedText: string | undefined }) {
  // 直接解析，不 useMemo：卡片只在悬停时存在，512 字切片的解析成本可忽略，
  // 而项目规范禁止 useMemo（门禁 `no-restricted-imports`）。
  const blocks = parseBlocks(text)
  const lead = citedText ? termsOf(citedText) : null
  const best = lead ? bestSupportScore(text, lead) : 0
  return (
    <div className="text-[13px] leading-5">
      <MarkdownBlocks
        blocks={blocks}
        compact
        {...(lead && best > 0
          ? { renderInline: (value: string) => <SupportedInline value={value} lead={lead} best={best} /> }
          : {})}
      />
    </div>
  )
}

/**
 * 一段行内原文：得分等于全文最高分的句子铺荧光笔（与正文被引句同一种样式）。
 * 每块各自切句打分，与 {@link bestSupportScore} 用同一套打分，所以分数可比。
 */
function SupportedInline({ value, lead, best }: { value: string; lead: Terms; best: number }) {
  const pieces = splitSentences(value)
  const keys = occurrenceKeys(pieces)
  return pieces.map((piece, pos) =>
    supportScore(lead, termsOf(piece)) === best ? (
      <CitationHighlight key={keys[pos]} active>
        <InlineTokens text={piece} />
      </CitationHighlight>
    ) : (
      <InlineTokens key={keys[pos]} text={piece} />
    ),
  )
}

/**
 * 底部渐隐的遮罩：最后 28px 从全透明到全不透明（内容自己淡出）。
 *
 * 用 `mask-image` 而不是盖一层半透明色：卡片是玻璃的，盖色会在卡片上留下一块
 * 颜色不同的横条；盖 `backdrop-blur` 更糟——正文透上来的部分会被糊成一条灰带。
 * 遮罩作用在文字自己身上，不引入任何覆盖层。
 *
 * 只在「下面还有内容」时挂：滚到底之后最后一行不该是淡的。
 */
const MASK_FADE_BOTTOM =
  '[-webkit-mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent)] [mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent)]'

/**
 * 细滚动条：工具类 `scrollbar-thin` 定义在 `globals.css`。
 *
 * 不用 Tailwind 的伪元素变体：`::-webkit-scrollbar:` 在 Tailwind v4 里要写成
 * 静态类名才被扫到，拼接的字符串常量扫不到（生成的 CSS 里根本没有这个规则）。
 */
const SCROLLBAR_THIN = 'scrollbar-thin'

/**
 * 引文区：限高可滚动 + 底部渐隐。
 *
 * 引文是整个切片（实测可达 800+ 字符），不限高卡片会顶出视口；限死高度又
 * 看不到全文。所以限高 + **可滚动**：用户能滚到底看全被引的原文。
 *
 * 渐隐用 CSS `mask-image` 让**文字自己淡出**，不盖任何覆盖层——
 * 卡片是玻璃（半透明 + backdrop-blur），盖一层半透明色或模糊色都会在卡片上
 * 留下一块颜色不一样的横条（正文透上来的部分会被糊成一条灰带）。
 *
 * 渐隐只在「下面还有内容」时出现（滚到底就撤掉），否则最后一行永远是淡的。
 * 溢出只能在渲染后量（`scrollHeight > clientHeight`），所以用 `useLayoutEffect`
 * 在绘制前测一次。
 */
function QuoteArea({ text, loading, citedText }: { text: string; loading: boolean; citedText: string | undefined }) {
  const t = useTranslations(NAMESPACE)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [hasBelow, setHasBelow] = useState(false)

  // 依赖是 text 而不是 ref：ref 每次渲染都是同一个对象，进依赖没有意义。
  // text 变了才重新量；loading 不进依赖——它只换占位文字，不换尺寸。
  useLayoutEffect(() => {
    const el = bodyRef.current
    const update = () => {
      if (!el || !text) {
        setHasBelow(false)
        return
      }
      setHasBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 2)
    }
    update()
    // oxlint-disable-next-line github/prefer-observers -- 要的是「滚动到了哪里」，IntersectionObserver 只报可见比例，给不出滚动位置
    el?.addEventListener('scroll', update)
    return () => el?.removeEventListener('scroll', update)
  }, [text])

  return (
    <div className="relative mt-1">
      <div
        ref={bodyRef}
        className={`max-h-[220px] overflow-y-auto overscroll-contain border-l-2 border-evidence pr-2 pl-2.5 text-control ${SCROLLBAR_THIN} ${
          hasBelow ? MASK_FADE_BOTTOM : ''
        }`}
      >
        {loading ? (
          <span className="text-control">{t('loading')}</span>
        ) : (
          <QuoteBody text={text} citedText={citedText} />
        )}
      </div>
    </div>
  )
}

export function SourcePopover({
  citation,
  loading,
  body,
  error,
  href,
  doubtReason,
  onFixDoubt,
  vote = null,
  onVote,
  onPreview,
  citedText,
}: SourcePopoverProps) {
  const t = useTranslations(NAMESPACE)
  const locale = useLocale()
  const safeHref = safeHttpUrl(href)
  if (doubtReason !== undefined) {
    return (
      <DoubtCard
        citation={citation}
        reason={doubtReason}
        href={safeHref}
        onPreview={onPreview}
        onFix={onFixDoubt}
      />
    )
  }

  const quote = body ?? citation.excerpt
  const publicSource = isPublicSource(citation)

  return (
    // 卡片本体是 div：引文区要放 Markdown 渲染出的块级元素（h2 / ul / p），
    // 不能塞在 span 里。卡片挂在 body 上（portal），不在行内上下文里。
    <div role="tooltip" id={`cite-card-${citation.n}`} className={`${CARD} w-[356px]`}>
      <div className="flex items-center gap-2 text-[12px] text-body-secondary">
        <PopoverIcon citation={citation} />
        <CitationNameLink citation={citation} text={headerLabel(citation)} className="min-w-0 truncate" />
        <span
          className={`ml-auto shrink-0 rounded-[6px] px-[7px] text-[12px] leading-5 ${
            publicSource ? 'bg-evidence-tint text-evidence-text' : 'bg-muted text-body-secondary'
          }`}
        >
          {publicSource ? t('publicWeb') : t('yourDocuments')}
        </span>
        {onVote ? (
          <FeedbackButtons value={vote} onChange={onVote} subject={t('feedbackSubject')} />
        ) : null}
      </div>

      <div className="mt-2 mb-1.5 text-[14px] font-semibold">
        <TitleText text={titleLine(citation, t)} href={publicSource ? safeHref : null} />
      </div>

      <QuoteArea text={quote} loading={Boolean(loading)} citedText={citedText} />

      {error ? <div className="mt-1.5 text-[12px] text-caution">{error}</div> : null}

      <div className="mt-2.5 flex items-center justify-between gap-3 text-[12px] text-body-tertiary">
        <span className="min-w-0 truncate">
          {[recallText(citation.recall, t), dateLineOf(citation, t, locale)]
            .filter(Boolean)
            .join(' · ')}
        </span>
        {onPreview || safeHref ? (
          <span className="flex shrink-0 items-center gap-3">
            {onPreview ? <PreviewButton onClick={onPreview} /> : null}
            {safeHref ? <OpenLink href={safeHref} /> : null}
          </span>
        ) : null}
      </div>
    </div>
  )
}

/** 存疑卡：这处引用没能在原文里找到支撑。 */
function DoubtCard({
  citation,
  reason,
  href,
  onPreview,
  onFix,
}: {
  citation: ReferenceV
  reason: string
  href: string | null
  onPreview: (() => void) | undefined
  onFix: (() => Promise<DoubtFixResultV>) | undefined
}) {
  const t = useTranslations(NAMESPACE)
  const publicSource = isPublicSource(citation)
  const page = pageText(citation, t)
  const toLibrary = citationTargetOf(citation).kind === 'library'

  return (
    <div role="tooltip" id={`cite-card-${citation.n}`} className={`${CARD} w-[360px]`}>
      <div className="flex items-center gap-2 text-[12px] font-semibold text-caution">
        <WarnIcon size={13} strokeWidth={2.4} />
        {t('doubtTitle')}
        <span className="ml-auto shrink-0 rounded-[6px] bg-evidence-tint px-[7px] text-[12px] leading-5 font-medium text-evidence-text">
          {publicSource ? t('publicWeb') : t('yourDocuments')}
        </span>
      </div>

      <div className="mt-2 text-[14px] font-semibold">
        {toLibrary ? (
          <CitationNameLink citation={citation} text={citation.title} />
        ) : (
          <TitleText text={citation.title} href={publicSource ? href : null} />
        )}
        {publicSource ? '' : t('pageSuffix', { page })}
      </div>
      <div className="mt-1 text-control">{reason || t('doubtFallback')}</div>

      {onFix ? <FixDoubt onFix={onFix} /> : null}

      {onPreview || href ? (
        <div className="mt-2.5 flex items-center justify-end gap-3 text-[12px]">
          {onPreview ? <PreviewButton onClick={onPreview} /> : null}
          {href ? <OpenLink href={href} /> : null}
        </div>
      ) : null}
    </div>
  )
}

/** `message` 是后端给的原因（已是用户可读的文案）；没有就在渲染处取兜底文案。 */
type FixState = { kind: 'idle' } | { kind: 'pending' } | { kind: 'failed'; message: string }

/**
 * 存疑卡里的「修正这句」（BE-22）：后端改写那一句并复核，通过才替换。
 * 成功时页面换掉正文与结论，这一处不再存疑，卡片随之换成普通来源卡；
 * 没过或请求失败时在这里说明，正文不动。
 */
function FixDoubt({ onFix }: { onFix: () => Promise<DoubtFixResultV> }) {
  const t = useTranslations(NAMESPACE)
  const [state, setState] = useState<FixState>({ kind: 'idle' })

  const run = async () => {
    setState({ kind: 'pending' })
    try {
      const result = await onFix()
      if (!result.fixed) setState({ kind: 'failed', message: result.reason })
    } catch (err) {
      setState({ kind: 'failed', message: err instanceof Error ? err.message : '' })
    }
  }

  return (
    <div className="mt-2.5">
      <button
        type="button"
        onClick={run}
        disabled={state.kind === 'pending'}
        className="h-6 cursor-pointer rounded-pill bg-toolbar-pill px-2.5 text-[12px] text-control shadow-toolbar-pill transition-opacity hover:opacity-85 disabled:cursor-default disabled:opacity-60"
      >
        {state.kind === 'pending' ? t('doubtFixing') : t('doubtFix')}
      </button>
      <p aria-live="polite" className="mt-1.5 text-[12px] text-caution empty:hidden">
        {state.kind === 'failed' ? state.message || t('doubtFixFailed') : ''}
      </p>
    </div>
  )
}

/**
 * 引用的名字（文件名 / 站点名）：按 `citationTargetOf` 做成链接。
 *
 * - 网页：新标签打开原网页。
 * - 用户资料：去资料库 `/library?source=<id>&preview=1&chunk=<chunk_id>`——资料库定位到这份资料、
 *   自动打开预览并高亮被引切片。研究页（`/explore`）开新标签，免得打断可能还在跑的研究；
 *   其他页（报告详情）在当前页跳转。
 * - 没有可用目标：纯文字。
 */
export function CitationNameLink({
  citation,
  text,
  className = '',
}: {
  citation: ReferenceV
  text: string
  className?: string
}) {
  const t = useTranslations(NAMESPACE)
  const pathname = usePathname()
  const target = citationTargetOf(citation)
  const linkClass = `${className} rounded-[3px] text-inherit no-underline hover:underline focus-visible:outline-2 focus-visible:outline-evidence`

  if (target.kind === 'none') return <span className={className}>{text}</span>
  if (target.kind === 'web') {
    return (
      <a
        href={target.href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t('openInNewTab', { name: text })}
        className={linkClass}
      >
        {text}
      </a>
    )
  }
  const newTab = pathname.startsWith('/explore')
  return (
    <Link
      href={{
        pathname: '/library',
        query: { source: String(target.sourceId), preview: '1', chunk: String(citation.chunk_id) },
      }}
      target={newTab ? '_blank' : undefined}
      rel={newTab ? 'noopener noreferrer' : undefined}
      aria-label={newTab ? t('viewInLibraryNewTab', { name: text }) : t('viewInLibrary', { name: text })}
      className={linkClass}
    >
      {text}
    </Link>
  )
}

/** 标题：有安全链接就是链接，否则纯文字。 */
function TitleText({ text, href }: { text: string; href: string | null }) {
  if (!href) return text
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="text-title no-underline hover:underline"
    >
      {text}
    </a>
  )
}

function PreviewButton({ onClick }: { onClick: () => void }) {
  const t = useTranslations(NAMESPACE)
  return (
    <button
      type="button"
      onClick={onClick}
      className="cursor-pointer rounded-[3px] border-0 bg-transparent p-0 text-[12px] text-title hover:underline focus-visible:outline-2 focus-visible:outline-evidence"
    >
      {t('preview')}
    </button>
  )
}

function OpenLink({ href }: { href: string }) {
  const t = useTranslations(NAMESPACE)
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="text-title no-underline hover:underline"
    >
      {t('openOriginal')}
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
function titleLine(citation: ReferenceV, t: PopoverTranslator): string {
  return isPublicSource(citation) ? citation.title : pageText(citation, t)
}

/** 「第 4 页」；没有页码（纯文本 / Markdown）退回「第 N 段」。 */
function pageText(citation: ReferenceV, t: PopoverTranslator): string {
  return citation.page != null ? t('page', { page: citation.page }) : t('paragraph', { index: citation.chunk_index + 1 })
}

/** 召回方式 → 画板的说法；认不出的原样带出。 */
function recallText(recall: string, t: PopoverTranslator): string {
  const key = RECALL_KEY[recall]
  return key ? t(`recall.${key}`) : recall
}

/**
 * 日期行：公开网页是发布日期，用户资料是上传时间；字段缺失返回空串（不显示，不拿别的时间顶替）。
 * 字段是后端 BE-4 要补的可选字段，现在拿不到就是空串。
 */
function dateLineOf(citation: ReferenceV, t: PopoverTranslator, locale: Locale): string {
  if (isPublicSource(citation)) {
    return citation.published_at ? t('publishedAt', { date: formatCalendarDate(citation.published_at, locale) }) : ''
  }
  return citation.uploaded_at ? t('uploadedAt', { date: formatCalendarDate(citation.uploaded_at, locale) }) : ''
}

