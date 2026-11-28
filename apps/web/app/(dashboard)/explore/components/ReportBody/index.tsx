'use client'

import { CitationBadge } from '@/components/argus/CitationBadge'
import type { ReferenceV } from '@/lib/api/sse'
import { parseBlocks, parseInline, type Block, type InlineToken } from '@/lib/markdown/parse'

import { SourcePopover } from '../SourcePopover'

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
  doubtful?: ReadonlySet<number>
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

export function ReportBody({
  text,
  citations,
  onSelectCitation,
  doubtful,
  doubtfulSentences = NO_SENTENCES,
  streaming = false,
}: ReportBodyProps) {
  const blocks = parseBlocks(text)
  const showCursor = streaming && text.length > 0
  const blockKeys = occurrenceKeys(blocks.map(blockTextOf))

  return (
    <article aria-label="研究报告" className="text-[16px] leading-[29px] text-body">
      {blocks.map((block, pos) => (
        <BlockView
          key={blockKeys[pos]}
          block={block}
          citations={citations}
          onSelect={onSelectCitation}
          doubtful={doubtful}
          doubtfulSentences={doubtfulSentences}
          cursor={showCursor && pos === blocks.length - 1}
        />
      ))}
    </article>
  )
}

interface BlockViewProps {
  block: Block
  citations: Map<number, ReportCitation>
  onSelect: (reference: ReferenceV) => void
  doubtful: ReadonlySet<number> | undefined
  doubtfulSentences: readonly string[]
  cursor: boolean
}

function BlockView({
  block,
  citations,
  onSelect,
  doubtful,
  doubtfulSentences,
  cursor,
}: BlockViewProps) {
  // 列表项的 key 由内容派生（同样的输入总得到同样的 key），不用数组下标。
  const itemKeys = occurrenceKeys(listItemsOf(block))
  const rowKeys = occurrenceKeys(tableRowsOf(block))
  const cellKeys = occurrenceKeys(tableCellsOf(block))
  const inline = (value: string) => (
    <InlineWithCitations
      text={value}
      citations={citations}
      onSelect={onSelect}
      doubtful={doubtful}
      doubtfulSentences={doubtfulSentences}
    />
  )

  switch (block.kind) {
    case 'heading': {
      const Tag = HEADING_TAG[block.level]
      const size = HEADING_SIZE[block.level]
      return (
        <Tag className={`${size} mt-[22px] mb-2 font-semibold tracking-tight text-title`}>
          {inline(block.text)}
          {cursor ? <Cursor /> : null}
        </Tag>
      )
    }
    case 'ul':
      return (
        <ul className="my-3 list-disc pl-6">
          {block.items.map((item, pos) => (
            <li key={itemKeys[pos]}>{inline(item)}</li>
          ))}
        </ul>
      )
    case 'ol':
      return (
        <ol className="my-3 list-decimal pl-6">
          {block.items.map((item, pos) => (
            <li key={itemKeys[pos]}>{inline(item)}</li>
          ))}
        </ol>
      )
    case 'paragraph':
      return (
        <p className="my-0">
          {inline(block.text)}
          {cursor ? <Cursor /> : null}
        </p>
      )
    case 'table':
      return (
        <div className="my-4 overflow-x-auto">
          <table className="w-full border-collapse text-[14px] leading-6">
            <thead>
              <tr>
                {block.header.map((h, pos) => (
                  <th
                    key={itemKeys[pos]}
                    className="border-b border-divider px-2 py-1.5 text-left font-semibold text-title"
                  >
                    {inline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rowPos) => (
                <tr key={rowKeys[rowPos]}>
                  {row.map((cell, cellPos) => (
                    <td key={cellKeys[cellPos]} className="border-b border-divider px-2 py-1.5 align-top">
                      {inline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    default:
      return null
  }
}

/** 标题标签。查表而不是嵌套三元——嵌套三元在 lint 里是错的。 */
const HEADING_TAG: Record<2 | 3 | 4, 'h2' | 'h3' | 'h4'> = { 2: 'h2', 3: 'h3', 4: 'h4' }

/** 标题字号。 */
const HEADING_SIZE: Record<2 | 3 | 4, string> = {
  2: 'text-[19px] leading-7',
  3: 'text-[17px] leading-7',
  4: 'text-[16px] leading-7',
}

/** 列表项的纯文本。用来派生稳定的 React key。 */
function listItemsOf(block: Block): string[] {
  if (block.kind === 'ul' || block.kind === 'ol') return block.items
  return []
}

/** 表头单元格。 */
function tableCellsOf(block: Block): string[] {
  if (block.kind === 'table') return block.header
  return []
}

/** 表行的纯文本。 */
function tableRowsOf(block: Block): string[] {
  if (block.kind === 'table') return block.rows.map((r) => r.join(' | '))
  return []
}

/** 块的纯文本。用来派生稳定的 React key。 */
function blockTextOf(block: Block): string {
  switch (block.kind) {
    case 'heading':
    case 'paragraph':
      return block.text
    case 'ul':
    case 'ol':
      return block.items.join('')
    case 'table':
      return block.rows.map((r) => r.join('')).join('')
    default:
      return ''
  }
}

/**
 * 给一组内容派生互不相同的 key。
 *
 * 内容相同的两项要能区分开（两份一模一样的段落是可能的），所以同内容
 * 的第 N 项带 `#N` 后缀。同样的输入永远得到同样的 key——这是 key 稳定
 * 的前提，比数组下标可靠（下标会随中间插入而错位）。
 */
function occurrenceKeys(items: readonly string[]): string[] {
  const seen = new Map<string, number>()
  return items.map((item) => {
    const count = seen.get(item) ?? 0
    seen.set(item, count + 1)
    return `${item}#${count}`
  })
}

interface InlineWithCitationsProps {
  text: string
  citations: Map<number, ReportCitation>
  onSelect: (reference: ReferenceV) => void
  doubtful: ReadonlySet<number> | undefined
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
        const body = renderInlineTokens(segment.text, citations, onSelect, doubtful)
        if (!segment.doubtful) return <span key={segment.key}>{body}</span>
        return (
          <span
            key={segment.key}
            className="bg-caution-bg decoration-caution underline decoration-wavy decoration-1 underline-offset-2"
          >
            {body}
          </span>
        )
      })}
    </>
  )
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

const CITE_SPLIT_RE = /(\[\d+\])/

interface InlineTokenViewProps {
  token: InlineToken
  citations: Map<number, ReportCitation>
  onSelect: (reference: ReferenceV) => void
  doubtful: ReadonlySet<number> | undefined
}

function renderInlineTokens(
  text: string,
  citations: Map<number, ReportCitation>,
  onSelect: (reference: ReferenceV) => void,
  doubtful: ReadonlySet<number> | undefined,
): React.ReactNode[] {
  const tokens = parseInline(text)
  const tokenKeys = occurrenceKeys(tokens.map((t) => `${t.kind}:${t.value}`))
  return tokens.map((token, pos) => (
    <InlineTokenView
      key={tokenKeys[pos]}
      token={token}
      citations={citations}
      onSelect={onSelect}
      doubtful={doubtful}
    />
  ))
}

function InlineTokenView({
  token,
  citations,
  onSelect,
  doubtful,
}: InlineTokenViewProps) {
  // 行内代码里的方括号是**内容**不是引用——`` `data[1]` `` 的 [1] 指的是
  // 数组下标，切成角标会让用户点到一个毫不相干的资料。整段不切。
  if (token.kind === 'code') {
    return (
      <code className="rounded-[4px] bg-muted px-1 py-0.5 font-code text-[14px] text-title">
        {token.value}
      </code>
    )
  }

  const parts = token.value.split(CITE_SPLIT_RE)
  const partKeys = occurrenceKeys(parts)
  const rendered = parts.map((part, pos) => {
    const match = /^\[(\d+)\]$/.exec(part)
    if (!match?.[1]) return <span key={partKeys[pos]}>{part}</span>
    return (
      <CiteBadge
        key={partKeys[pos]}
        id={Number(match[1])}
        citations={citations}
        onSelect={onSelect}
        doubtful={doubtful}
      />
    )
  })

  // 粗体里的角标仍然是引用——模型写「**结论 [1] 成立**」是常见写法，
  // 把角标渲染成按钮的同时保留加粗，两者不冲突。
  if (token.kind === 'bold') return <strong className="font-semibold text-title">{rendered}</strong>
  return rendered
}

interface CiteBadgeProps {
  id: number
  citations: Map<number, ReportCitation>
  onSelect: (reference: ReferenceV) => void
  doubtful: ReadonlySet<number> | undefined
}

function CiteBadge({ id, citations, onSelect, doubtful }: CiteBadgeProps) {
  const entry = citations.get(id)

  // 编号对不上引用表时退回裸字符。后端 citation.py 明确说 [n] 只是 prompt
  // 里的软约束，模型可能编造或漏标编号——不能崩，也不能吞掉这个号。
  if (!entry) {
    return <span className="font-code text-[13px] text-body-tertiary">[{id}]</span>
  }

  const { reference } = entry

  return (
    <span
      onMouseEnter={() => entry.onHover?.()}
      onFocus={() => entry.onHover?.()}
    >
      <CitationBadge
        n={id}
        resolvable
        doubtful={doubtful?.has(id) ?? false}
        onClick={() => onSelect(reference)}
        popover={
          <SourcePopover
            citation={reference}
            loading={entry.loading}
            body={entry.body}
            error={entry.error}
            href={reference.url}
          />
        }
      />
    </span>
  )
}

/** 流式光标。实心绿点——设计稿里实心绿只给这个光标用。 */
function Cursor() {
  return (
    <span
      aria-hidden="true"
      className="ml-0.5 inline-block h-[9px] w-[9px] translate-y-[2px] rounded-full bg-evidence"
    />
  )
}
