'use client'

import { createContext, useContext, useState, type Dispatch, type SetStateAction } from 'react'

import { CitationBadge, CitationHighlight } from '@/components/argus/CitationBadge'
import type { FeedbackVote } from '@/components/argus/FeedbackButtons'
import { InlineTokens, MarkdownBlocks } from '@/components/argus/MarkdownBlocks'
import { occurrenceKeys } from '@/components/argus/MarkdownBlocks/keys'
import { SourcePreview } from '@/components/argus/SourcePreview'
import type { DoubtFixResultV } from '@/lib/api/reports'
import type { ReferenceV } from '@/lib/api/sse'
import { parseBlocks, parseInline, type InlineToken } from '@/lib/markdown/parse'

import { previewTargetOf, type PreviewTarget } from '../../sources'
import { SourcePopover, type FixState } from '../SourcePopover'

/**
 * 研究报告正文。
 *
 * 视觉规格来自设计稿 `docs/design/handoff/screens/research/MacV3.dc.html`
 * 与 `ResearchDone.dc.html`：
 * - 正文单栏居中，宽 760px
 * - 行内引用角标 17px、圆角 5px，平时浅绿底，悬停变实心绿带光晕
 * - 悬停角标弹出 356px 来源卡（来源 / 标题 / 带绿线的原文 / 打开原文）
 * - 存疑的句子铺琥珀底 + 波浪下划线，角标变空心琥珀方块
 *
 * ## 为什么不用旧的 StreamingReport
 *
 * 旧组件把角标渲染成普通按钮、悬停只给 title 提示（浏览器原生 tooltip），
 * 没有来源卡，也没有存疑高亮。设计稿的核心记忆点就在这两处，必须重写。
 *
 * ## 切分顺序：先切行内格式，再在每个 token 内切角标
 *
 * 反过来（先按 `[n]` 切）会把跨角标的行内格式切断——`**结论 ` 后面跟着
 * 角标，` 成立**` 又在另一个段里，两边的 `**` 都配不上对，加粗完全失效；
 * `` `data[1]` `` 里的 `[1]` 还会被误当成角标，而它其实只是数组下标。
 *
 * 所以顺序是：行内格式 → token 内再找角标 → 角标渲染成角标组件。
 */

/** 一条引用的展示态：角标 + 悬停时弹出的来源卡。 */
export interface ReportCitation {
  /** 引用表条目。 */
  reference: ReferenceV
  /** 正在拉原文。 */
  loading?: boolean
  /** 拉到的原文正文。 */
  body?: string
  /** 拉原文失败的原因。 */
  error?: string
  /**
   * 鼠标移到这个角标上。
   *
   * 来源卡要在**悬停**时就显示带绿线的原文（设计稿），而角标自带的
   * `excerpt` 只有 120 字（后端截断）——够不着「这句话到底有没有出处」
   * 这个结论。所以悬停就触发预取，拉到的原文缓存起来。
   */
  onHover?: () => void
}

/** 同一角标下被判存疑的**一处**：哪句话、什么理由。 */
export interface DoubtItem {
  /** 后端 `UnsupportedV.sentence`：正文的逐字片段，含角标。 */
  sentence: string
  reason: string
  /** 修正这一处（BE-22）。不给 = 来源卡不显示「修正这句」。 */
  fix?: () => Promise<DoubtFixResultV>
}

/** 一个角标编号的存疑情况：被判存疑的条数 + 每一处的句子与理由。 */
export interface DoubtInfo {
  count: number
  items: readonly DoubtItem[]
}

/** 比对用：去掉粗体、行内代码记号、角标与空白。 */
const DOUBT_MARKUP_RE = /\*\*|`|\[\d+(?:\s*,\s*\d+)*\]|\s/g

function normalizeForDoubt(text: string): string {
  return text.replaceAll(DOUBT_MARKUP_RE, '')
}

/**
 * 这一处角标的存疑条目；没被判存疑返回 undefined。
 *
 * 后端按**每一处**判（同一个 [1] 出现在三句里就判三次），所以不能按编号查：
 * 按编号会把一处的存疑扣到全文所有 [1] 头上，理由也张冠李戴。这里用角标前的
 * 被引句（`citedText`，从上一个分句边界算起）去对存疑句——被引句是存疑句的
 * 一段才算同一处。被引句为空（`[1]。[2]` 这类紧挨着的角标）时对不上，不标。
 */
function doubtFor(info: DoubtInfo | undefined, citedText: string): DoubtItem | undefined {
  if (!info) return undefined
  const lead = normalizeForDoubt(citedText)
  if (lead === '') return undefined
  return info.items.find((item) => normalizeForDoubt(item.sentence).includes(lead))
}

/** 默认值：模块级常量，避免每次渲染新建数组（默认 prop 用数组字面量是错的）。 */
const NO_SENTENCES: readonly string[] = []

export interface ReportBodyProps {
  /** 正文（Markdown）。 */
  text: string
  /** 引用表：编号 → 展示态。 */
  citations: Map<number, ReportCitation>
  /** 点角标。 */
  onSelectCitation: (reference: ReferenceV) => void
  /** 存疑的角标编号集合。后端 faithfulness 判定的无原文支撑项。 */
  doubtful?: ReadonlyMap<number, DoubtInfo>
  /**
   * 存疑的**原句**（后端 `UnsupportedV.sentence`，含角标标记）。
   *
   * 用来在正文里定位并高亮那句话。用户点「N 处存疑」才传进来——
   * 没点的时候不铺琥珀底，免得报告一打开就满屏黄。
   */
  doubtfulSentences?: readonly string[]
  /** 流仍在进行：末尾带光标。 */
  streaming?: boolean
}

/**
 * 来源卡的点赞点踩状态。来源卡一收起就卸载，状态不能放卡里，也不能放单个角标里
 * （同一个编号在正文里会出现多次，应该共用一份）——放在 `ReportBody`，经 context 下发。
 * BE-5 未就绪，只在页面内存里，不落库。
 */
type CiteVotes = Readonly<Record<number, FeedbackVote | null>>
// 拆成「值」与「setState」两个 context：各自引用稳定，Provider 的 value 不必每次渲染新建。
const CiteVotesContext = createContext<CiteVotes>({})
const CiteSetVotesContext = createContext<Dispatch<SetStateAction<CiteVotes>> | null>(null)

/**
 * 资料预览抽屉的状态，同样放在 `ReportBody`（来源卡卸载后抽屉要留着）。
 * `target` 在关闭后保留，抽屉退场动画期间内容不闪；`open` 单独控制显隐。
 */
interface CitePreview {
  target: PreviewTarget | null
  open: boolean
}
const CiteSetPreviewContext = createContext<Dispatch<SetStateAction<CitePreview>> | null>(null)

export function ReportBody({
  text,
  citations,
  onSelectCitation,
  doubtful,
  doubtfulSentences = NO_SENTENCES,
  streaming = false,
}: ReportBodyProps) {
  const [votes, setVotes] = useState<CiteVotes>({})
  const [preview, setPreview] = useState<CitePreview>({ target: null, open: false })
  const blocks = parseBlocks(text)
  const showCursor = streaming && text.length > 0

  return (
    // 外层 `ResearchReport` 已经是 `<article aria-label="研究报告">`，这里不再重复地标。
    <CiteVotesContext.Provider value={votes}>
      <CiteSetVotesContext.Provider value={setVotes}>
        <CiteSetPreviewContext.Provider value={setPreview}>
          <div className="text-[16px] leading-[29px] text-body">
            <MarkdownBlocks
              blocks={blocks}
              cursor={showCursor}
              renderInline={(value) => (
                <InlineWithCitations
                  text={value}
                  citations={citations}
                  onSelect={onSelectCitation}
                  doubtful={doubtful}
                  doubtfulSentences={doubtfulSentences}
                />
              )}
            />
          </div>
          <SourcePreview
            sourceId={preview.target?.sourceId ?? null}
            open={preview.open}
            onClose={() => setPreview((prev) => ({ ...prev, open: false }))}
            {...(preview.target
              ? {
                  highlightChunkId: preview.target.highlightChunkId,
                  ...(preview.target.webSummary ? { webSummary: preview.target.webSummary } : {}),
                }
              : {})}
          />
        </CiteSetPreviewContext.Provider>
      </CiteSetVotesContext.Provider>
    </CiteVotesContext.Provider>
  )
}

interface InlineWithCitationsProps {
  text: string
  citations: Map<number, ReportCitation>
  onSelect: (reference: ReferenceV) => void
  doubtful: ReadonlyMap<number, DoubtInfo> | undefined
  doubtfulSentences: readonly string[]
}

function InlineWithCitations({
  text,
  citations,
  onSelect,
  doubtful,
  doubtfulSentences,
}: InlineWithCitationsProps) {
  // 存疑高亮在**原始文本**上切（切完再走行内解析），这样一句话中间夹着
  // `**加粗**` 也能整体命中；先解析行内格式再切会漏掉被标记打断的句子。
  const segments = splitDoubtful(text, doubtfulSentences)

  return (
    <>
      {segments.map((segment) => {
        // 行内格式（粗体 / 行内代码）由 `InlineTokens` 切；token 内的文字再在这里切角标。
        // 行内代码不经 `renderText`，里面的 `[1]`（数组下标）不会被当成角标。
        const body = (
          <CitedInline
            text={attachRunsToBold(segment.text)}
            citations={citations}
            onSelect={onSelect}
            doubtful={doubtful}
          />
        )
        if (!segment.doubtful) return <span key={segment.key}>{body}</span>
        return (
          <span
            key={segment.key}
            data-doubtful-sentence=""
            className="rounded-[3px] bg-caution-bg [box-decoration-break:clone] underline decoration-caution decoration-wavy decoration-1 underline-offset-[5px] transition-[background-color,text-decoration-color] duration-150"
          >
            {body}
          </span>
        )
      })}
    </>
  )
}

/** 文本开头的一串角标（可带前导空白）。 */
const LEADING_RUN_RE = /^\s*\[\d+\](?:\s*\[\d+\])*/

/**
 * `**…。**[9]` → `**…。[9]**`：紧跟粗体的角标并进粗体。
 *
 * 粗体与它后面的文字是两个行内 token，角标所在 token 里前面没有文字，
 * 荧光笔就找不到被引句（2026-12-07 统计开发库 164 个角标里有 28 个是这种写法）。
 * 并进粗体后角标与句子在同一个 token 里；粗体里的角标本来就照常渲染。
 * 按 `parseInline` 的切法拼回，行内代码原样保留（里面的 `[1]` 不是角标）。
 */
function attachRunsToBold(text: string): string {
  const tokens = parseInline(text)
  return tokens
    .map((token, pos) => {
      if (token.kind === 'code') return `\`${token.value}\``
      if (token.kind === 'bold') {
        const next = tokens[pos + 1]
        const run = next?.kind === 'text' ? (LEADING_RUN_RE.exec(next.value)?.[0] ?? '') : ''
        return `**${token.value}${run.trim()}**`
      }
      const prev = tokens[pos - 1]
      return prev?.kind === 'bold' ? token.value.replace(LEADING_RUN_RE, '') : token.value
    })
    .join('')
}

/** 一段文本：普通段 or 存疑段。 */
interface Segment {
  text: string
  doubtful: boolean
  key: string
}

/**
 * 按存疑原句把文本切开。
 *
 * 存疑句是后端给的**原句**（含 `[n]` 角标标记），正文里逐字存在，所以
 * 能直接按它切。切不出来就整段当普通文本——不编造高亮位置。
 */
function splitDoubtful(text: string, sentences: readonly string[]): Segment[] {
  if (sentences.length === 0) {
    return [{ text, doubtful: false, key: `${text}#0` }]
  }

  // 按句长降序切：长句优先，避免短句先切走把长句打散。
  const sorted = sentences.toSorted((a, b) => b.length - a.length)
  const parts: Segment[] = []
  let rest = text

  while (rest.length > 0) {
    let hitIndex = -1
    let hitSentence = ''
    for (const sentence of sorted) {
      if (sentence.length === 0) continue
      const at = rest.indexOf(sentence)
      if (at !== -1 && (hitIndex === -1 || at < hitIndex)) {
        hitIndex = at
        hitSentence = sentence
      }
    }
    if (hitIndex < 0) {
      parts.push({ text: rest, doubtful: false, key: `${rest}#${parts.length}` })
      break
    }
    if (hitIndex > 0) {
      parts.push({ text: rest.slice(0, hitIndex), doubtful: false, key: `${rest}#${parts.length}` })
    }
    parts.push({
      text: hitSentence,
      doubtful: true,
      key: `${hitSentence}#${parts.length}`,
    })
    rest = rest.slice(hitIndex + hitSentence.length)
  }

  if (parts.length === 0) {
    return [{ text, doubtful: false, key: `${text}#0` }]
  }
  return parts
}

interface CitedInlineProps {
  text: string
  citations: Map<number, ReportCitation>
  onSelect: (reference: ReferenceV) => void
  doubtful: ReadonlyMap<number, DoubtInfo> | undefined
}

/** 一段行内文本：切出「被引句 + 角标」，粗体里的角标同样是引用。 */
function CitedInline({ text, citations, onSelect, doubtful }: CitedInlineProps) {
  const groups = splitCitedGroups(parseInline(text))
  const groupKeys = occurrenceKeys(groups.map((g) => `${g.plain}|${g.lead}|${g.ids.join(',')}`))
  return groups.map((group, pos) => (
    <CitedGroup
      key={groupKeys[pos]}
      group={group}
      citations={citations}
      onSelect={onSelect}
      doubtful={doubtful}
    />
  ))
}

/**
 * 一段「句子 + 紧跟其后的一串角标」。
 *
 * - `plain`：这一段里与角标无关的前文（原样输出）；
 * - `lead`：紧贴角标的那句话——荧光笔铺在它下面；
 * - `ids`：紧跟 `lead` 的相邻角标（`[1][3]`）。
 *
 * `plain` / `lead` 是行内 Markdown（可含粗体、行内代码），交给 `InlineTokens` 渲染：
 * 被引句常常跨好几个行内 token（「用 `EXPLAIN ANALYZE` 排查」），只在角标所在的
 * 那个 token 里找句子会只亮半句、或一个字都不亮。
 */
interface CitedGroupData {
  plain: string
  lead: string
  ids: number[]
}

/** 一串相邻角标：`[1]`、`[1][3]`、`[1] [3]`。 */
const CITE_RUN_RE = /(\[\d+\](?:\s*\[\d+\])*)/

/**
 * 「这句话」的左边界：上一个分句 / 句末标点。
 *
 * 画板里被引的是「pgvector 通常是更省事的起点」——从上一个逗号之后开始，
 * 不是整个长句。边界字符只取明确的中西文标点与换行；顿号不算（「A、B、C
 * 都支持」是一个并列短语）。
 *
 * 角标前面没有标点边界时，整段前文都归 `lead`，所以只有文本里确实没有标点
 * 才会出现长高亮；角标紧跟另一个角标时 `lead` 为空，不亮。
 *
 * 角标紧跟的标点不算边界（`…A，B。[1]` 亮「B。」）：模型的中文输出习惯是
 * 句号后接角标，2026-12-07 统计开发库 164 个角标里有 59 个是这种写法，
 * 把句号当边界会让它们全都不亮。
 */
const CLAUSE_BOUNDARY_RE = /[，。：；！？,.:;!?\n]/

/**
 * 角标前面可以跳过的结尾：分句标点、空白，以及右引号 / 右括号——
 * 「“……达到 35%。”[6]」里句号在引号里面，不跳过「”」会只亮一个引号。
 */
const TRAILING_RE = /[，。：；！？,.:;!?\s”’」』）)\]"']/

/** 半角标点后面紧跟字母或数字时不是边界：`1,792`、`1.792`、`0.8.0`、`v1.26`。 */
const ASCII_PUNCT_RE = /[,.:;!?]/
const ALNUM_RE = /[A-Za-z0-9]/

function isBoundaryAt(text: string, i: number): boolean {
  const ch = text.charAt(i)
  if (!CLAUSE_BOUNDARY_RE.test(ch)) return false
  return !(ASCII_PUNCT_RE.test(ch) && ALNUM_RE.test(text.charAt(i + 1)))
}

/**
 * 把一串行内 token 切成若干「前文 + 被引句 + 角标串」。
 *
 * 角标只在文字与粗体里找（行内代码里的 `[1]` 是数组下标）；被引句的左边界在
 * 上一个角标串之后的**所有** token 里找，行内代码整体算句内文字（里面的 `.` `;`
 * 不是句子边界）。
 */
function splitCitedGroups(tokens: readonly InlineToken[]): CitedGroupData[] {
  const groups: CitedGroupData[] = []
  let pending: InlineToken[] = []

  for (const token of tokens) {
    if (token.kind === 'code') {
      pending.push(token)
      continue
    }
    const parts = token.value.split(CITE_RUN_RE)
    for (let pos = 0; pos < parts.length; pos += 2) {
      const text = parts[pos] ?? ''
      if (text !== '') pending.push({ kind: token.kind, value: text })
      const run = parts[pos + 1]
      if (run === undefined) continue
      const [plain, lead] = cutLead(pending)
      groups.push({
        plain: toMarkdown(plain),
        lead: toMarkdown(lead),
        ids: [...run.matchAll(/\d+/g)].map((m) => Number(m[0])),
      })
      pending = []
    }
  }
  if (pending.length > 0) groups.push({ plain: toMarkdown(pending), lead: '', ids: [] })
  return groups
}

/** 在被引句的左边界处把 token 串切成「前文」与「被引句」两半，跨边界的 token 一分为二。 */
function cutLead(tokens: readonly InlineToken[]): [InlineToken[], InlineToken[]] {
  // 行内代码换成等长的非边界字符：位置照算，里面的标点不当边界。
  const masked = tokens.map((t) => (t.kind === 'code' ? 'x'.repeat(t.value.length) : t.value)).join('')
  const cut = lastBoundaryEnd(masked)
  const plain: InlineToken[] = []
  const lead: InlineToken[] = []
  let start = 0
  for (const token of tokens) {
    const end = start + token.value.length
    if (end <= cut) plain.push(token)
    else if (start >= cut) lead.push(token)
    else {
      // 边界只可能落在文字或粗体里（行内代码已被换成非边界字符）。
      plain.push({ kind: token.kind, value: token.value.slice(0, cut - start) })
      lead.push({ kind: token.kind, value: token.value.slice(cut - start) })
    }
    start = end
  }
  return [plain, lead]
}

/** token 拼回行内 Markdown，交给 `InlineTokens` 渲染（与 `parseInline` 的切法互逆）。 */
function toMarkdown(tokens: readonly InlineToken[]): string {
  return tokens
    .map((t) => {
      if (t.kind === 'code') return `\`${t.value}\``
      if (t.kind === 'bold') return `**${t.value}**`
      return t.value
    })
    .join('')
}

/**
 * 被引句的起点：跳过末尾紧挨角标的标点与空白，再找上一个边界字符之后的位置；
 * 没有边界返回 0（整段都是被引句）。只剩标点（`[1]。[2]`）返回末尾，不亮。
 */
function lastBoundaryEnd(text: string): number {
  let end = text.length
  while (end > 0 && TRAILING_RE.test(text.charAt(end - 1))) {
    end -= 1
  }
  if (end === 0) return text.length
  for (let i = end - 1; i >= 0; i -= 1) {
    if (isBoundaryAt(text, i)) return i + 1
  }
  return 0
}

interface CitedGroupProps {
  group: CitedGroupData
  citations: Map<number, ReportCitation>
  onSelect: (reference: ReferenceV) => void
  doubtful: ReadonlyMap<number, DoubtInfo> | undefined
}

/**
 * 被引句 + 角标串。
 *
 * 任一相邻角标展开（悬停 / 聚焦 / 鼠标移进来源卡）时，它前面那句话铺荧光笔
 * ——画板里 [1][3] 同指一句，悬停哪个都亮。展开状态按角标编号记成集合，
 * 而不是计数：同一个角标先 focus 再 hover 会连报两次「展开」，计数会漂。
 */
function CitedGroup({ group, citations, onSelect, doubtful }: CitedGroupProps) {
  const [openIds, setOpenIds] = useState<ReadonlySet<number>>(() => new Set())
  const setOpen = (id: number, open: boolean) =>
    setOpenIds((prev) => {
      if (prev.has(id) === open) return prev
      const next = new Set(prev)
      if (open) next.add(id)
      else next.delete(id)
      return next
    })

  return (
    <>
      <InlineTokens text={group.plain} />
      {group.lead === '' ? null : (
        <CitationHighlight active={openIds.size > 0}>
          <InlineTokens text={group.lead} />
        </CitationHighlight>
      )}
      {group.ids.map((id, pos) => (
        <CiteBadge
          // 同一串里允许重复编号（[1][1]），带位置后缀。
          key={`${id}#${pos}`}
          id={id}
          citations={citations}
          onSelect={onSelect}
          doubtful={doubtful}
          citedText={group.lead.replaceAll(/\*\*|`/g, '')}
          onOpenChange={(open) => setOpen(id, open)}
        />
      ))}
    </>
  )
}

interface CiteBadgeProps {
  id: number
  citations: Map<number, ReportCitation>
  onSelect: (reference: ReferenceV) => void
  doubtful: ReadonlyMap<number, DoubtInfo> | undefined
  /** 这个角标前面的被引句（纯文本），来源卡据此在原文里标出支撑它的那句。 */
  citedText: string
  onOpenChange: (open: boolean) => void
}

function CiteBadge({ id, citations, onSelect, doubtful, citedText, onOpenChange }: CiteBadgeProps) {
  const entry = citations.get(id)
  const votes = useContext(CiteVotesContext)
  const setVotes = useContext(CiteSetVotesContext)
  const setPreview = useContext(CiteSetPreviewContext)
  // 修正存疑的进度放在角标这层：来源卡收起就卸载，失败原因放卡里会跟着丢。
  // 每一处角标各自一份——存疑本来就按每一处判。
  const [fixState, setFixState] = useState<FixState>({ kind: 'idle' })

  // 编号对不上引用表时退回裸字符。后端 citation.py 明确说 [n] 只是 prompt
  // 里的软约束，模型可能编造或漏标编号——不能崩，也不能吞掉这个号。
  if (!entry) {
    return <span className="font-code text-[13px] text-body-tertiary">[{id}]</span>
  }

  const { reference } = entry
  const doubt = doubtFor(doubtful?.get(id), citedText)
  const fix = doubt?.fix
  const runFix = fix
    ? async () => {
        setFixState({ kind: 'pending' })
        try {
          const result = await fix()
          setFixState(result.fixed ? { kind: 'idle' } : { kind: 'failed', message: result.reason })
        } catch (err) {
          setFixState({ kind: 'failed', message: err instanceof Error ? err.message : '' })
        }
      }
    : undefined

  return (
    <span
      onMouseEnter={() => entry.onHover?.()}
      onFocus={() => entry.onHover?.()}
    >
      <CitationBadge
        n={id}
        resolvable
        doubtful={doubt !== undefined}
        onClick={() => onSelect(reference)}
        onOpenChange={onOpenChange}
        popover={
          <SourcePopover
            citation={reference}
            loading={entry.loading}
            body={entry.body}
            error={entry.error}
            href={reference.url}
            doubtReason={doubt?.reason}
            onFixDoubt={runFix}
            fixState={fixState}
            citedText={citedText}
            vote={votes[id] ?? null}
            onVote={setVotes ? (next) => setVotes((prev) => ({ ...prev, [id]: next })) : undefined}
            onPreview={
              setPreview
                ? () => setPreview({ target: previewTargetOf(reference), open: true })
                : undefined
            }
          />
        }
      />
    </span>
  )
}
