import type { ReactNode } from 'react'

import { parseInline, type Block, type InlineToken } from '@/lib/markdown/parse'
import type { BlockRange } from '@/lib/sourceText'

import { occurrenceKeys } from './keys'

/**
 * Markdown 块级 / 行内渲染（`lib/markdown/parse.ts` 的产物 → React 元素）。
 *
 * 从研究报告正文 `ReportBody` 抽出来，报告与资料预览共用同一套渲染，样式只在这一处。
 * 与引用无关：报告要在行内文本里插入引用角标，经 `renderInline` / `renderText` 插槽传入；
 * 不传就只渲染粗体和行内代码。
 *
 * 全程用 React 文本节点，没有 `dangerouslySetInnerHTML`（理由见 parse.ts 头注释）。
 */

export interface MarkdownBlocksProps {
  blocks: readonly Block[]
  /** 渲染一段行内文本（标题 / 段落 / 列表项 / 表格单元格）。不传 = 只处理粗体与行内代码。 */
  renderInline?: (text: string) => ReactNode
  /** 流式光标：加在最后一块的末尾（只有标题、段落、代码块会画）。 */
  cursor?: boolean
  /** 高亮范围（块 / 列表项 / 表格行粒度）：命中的元素带 `data-highlight` 与荧光底。 */
  highlight?: BlockRange | null
  /**
   * 紧凑模式：窄容器用（来源卡 356px 宽）。
   * 标题、表格、代码的字号与上下间距收一档；段落与列表沿用容器继承的字号。
   */
  compact?: boolean
}

/** 默认的行内渲染：不插角标，只认粗体 / 行内代码。 */
function plainInline(text: string): ReactNode {
  return <InlineTokens text={text} />
}

export function MarkdownBlocks({
  blocks,
  renderInline = plainInline,
  cursor = false,
  highlight = null,
  compact = false,
}: MarkdownBlocksProps) {
  const blockKeys = occurrenceKeys(blocks.map(blockTextOf))
  return (
    <>
      {blocks.map((block, pos) => (
        <BlockView
          key={blockKeys[pos]}
          block={block}
          index={pos}
          inline={renderInline}
          cursor={cursor && pos === blocks.length - 1}
          highlight={highlight}
          compact={compact}
        />
      ))}
    </>
  )
}

/** 第 `block` 块的第 `item` 个单元（列表项 / 表格行；其余块恒为 0）是否落在高亮范围内。 */
function isLit(range: BlockRange | null, block: number, item: number): boolean {
  if (!range) return false
  const afterFrom =
    block > range.from.block || (block === range.from.block && item >= range.from.item)
  const beforeTo = block < range.to.block || (block === range.to.block && item <= range.to.item)
  return afterFrom && beforeTo
}

/** 命中高亮时的标记：`data-highlight` 供调用方滚动定位，荧光底在各元素的 className 里。 */
function litAttr(lit: boolean): { 'data-highlight'?: '' } {
  return lit ? { 'data-highlight': '' } : {}
}

const LIT_ROW = 'bg-evidence-tint'
const LIT_BG = `rounded-[3px] ${LIT_ROW}`

interface BlockViewProps {
  block: Block
  index: number
  inline: (text: string) => ReactNode
  cursor: boolean
  highlight: BlockRange | null
  compact: boolean
}

/** 标题层级。查表而不是嵌套三元——嵌套三元在 lint 里是错的。 */
type HeadingLevel = 2 | 3 | 4

/** 紧凑模式的标题字号：来源卡 356px 宽，19px 的标题会撑爆一行。 */
const HEADING_SIZE_COMPACT: Record<HeadingLevel, string> = {
  2: 'text-[15px] leading-6',
  3: 'text-[14px] leading-6',
  4: 'text-[13px] leading-5',
}

function BlockView({ block, index, inline, cursor, highlight, compact }: BlockViewProps) {
  const lit = isLit(highlight, index, 0)
  switch (block.kind) {
    case 'heading': {
      const Tag = HEADING_TAG[block.level]
      const size = compact ? HEADING_SIZE_COMPACT[block.level] : HEADING_SIZE[block.level]
      return (
        <Tag
          {...litAttr(lit)}
          className={`${size} ${compact ? 'mt-3 mb-1' : 'mt-[22px] mb-2'} font-semibold tracking-[-0.01em] text-title first:mt-0 ${lit ? LIT_BG : ''}`}
        >
          {inline(block.text)}
          {cursor ? <Cursor /> : null}
        </Tag>
      )
    }
    case 'ul':
    case 'ol':
      return <ListView block={block} index={index} inline={inline} highlight={highlight} compact={compact} />
    case 'paragraph':
      return (
        <ParagraphView block={block} inline={inline} cursor={cursor} lit={lit} />
      )
    case 'table':
      return <TableView block={block} index={index} inline={inline} highlight={highlight} compact={compact} />
    case 'code':
      // 代码原样显示：不解析角标与粗体（代码里的 `[1]` 是数组下标，不是引用）。
      return (
        <pre
          {...litAttr(lit)}
          className={`${compact ? 'my-2' : 'my-3'} overflow-x-auto rounded-row ${lit ? LIT_ROW : 'bg-subtle'} px-3 py-2.5 font-code text-[12px] leading-[19px] text-title shadow-[inset_0_0_0_0.5px_var(--ring)]`}
        >
          <code>{block.code}</code>
          {cursor ? <Cursor /> : null}
        </pre>
      )
    default:
      return null
  }
}

/**
 * 水平线：整行都是 `---`（或 `***` / `___`，CommonMark 的三种写法）。
 *
 * 解析器不认水平线（它只出标题 / 段落 / 列表 / 表格 / 代码），所以 `---`
 * 会变成一个普通段落，源码原样显示给用户。这里在渲染层拦掉。
 *
 * 只认**整行**都是分隔符的段落——段落里有 `---` 但同行还有别的文字时，
 * 那是正文里的破折号，不是水平线。
 */
const RULE_RE = /^(?:-{3,}|\*{3,}|_{3,})$/

function horizontalRuleLines(text: string): string[] {
  return text.split('\n').filter((line) => RULE_RE.test(line.trim()))
}

interface ParagraphViewProps {
  block: Extract<Block, { kind: 'paragraph' }>
  inline: (text: string) => ReactNode
  cursor: boolean
  lit: boolean
}

function ParagraphView({ block, inline, cursor, lit }: ParagraphViewProps) {
  const rules = horizontalRuleLines(block.text)
  if (rules.length > 0) {
    return (
      <div {...litAttr(lit)} className={`my-3 flex flex-col gap-2 ${lit ? LIT_BG : ''}`}>
        {rules.map((rule, i) => (
          <hr key={`${rule}-${i}`} className="h-px w-full border-0 bg-divider" />
        ))}
      </div>
    )
  }
  return (
    <p {...litAttr(lit)} className={`my-0 ${lit ? LIT_BG : ''}`}>
      {inline(block.text)}
      {cursor ? <Cursor /> : null}
    </p>
  )
}

interface ListViewProps {
  block: Extract<Block, { kind: 'ul' | 'ol' }>
  index: number
  inline: (text: string) => ReactNode
  highlight: BlockRange | null
  compact: boolean
}

function ListView({ block, index, inline, highlight, compact }: ListViewProps) {
  // 列表项的 key 由内容派生（同样的输入总得到同样的 key），不用数组下标。
  const itemKeys = occurrenceKeys(block.items)
  const Tag = block.kind
  const marker = block.kind === 'ul' ? 'list-disc' : 'list-decimal'
  return (
    <Tag className={`${compact ? 'my-1.5' : 'my-3'} ${marker} ${compact ? 'pl-4' : 'pl-6'}`}>
      {block.items.map((item, pos) => {
        const lit = isLit(highlight, index, pos)
        return (
          <li key={itemKeys[pos]} {...litAttr(lit)} className={lit ? LIT_BG : ''}>
            {inline(item)}
          </li>
        )
      })}
    </Tag>
  )
}

interface TableViewProps {
  block: Extract<Block, { kind: 'table' }>
  index: number
  inline: (text: string) => ReactNode
  highlight: BlockRange | null
  compact: boolean
}

/** 表格行的高亮单元：表头 = 0，第 i 个数据行 = i + 1。 */
function TableView({ block, index, inline, highlight, compact }: TableViewProps) {
  const headerKeys = occurrenceKeys(block.header)
  const rowKeys = occurrenceKeys(block.rows.map((r) => r.join(' | ')))
  // 每行的单元格各自派生 key——**不能**共用表头那一份：同一列在两行里
  // 内容相同是常事（表头与首行同字），共用 key 会让 React 报「重复 key」。
  const cellKeyRows = block.rows.map((row) => occurrenceKeys(row))
  const headLit = isLit(highlight, index, 0)
  return (
    <div className={`${compact ? 'my-2' : 'my-4'} overflow-x-auto`}>
      <table className={`w-full border-collapse ${compact ? 'text-[12px] leading-5' : 'text-[14px] leading-6'}`}>
        <thead>
          <tr {...litAttr(headLit)} className={headLit ? LIT_ROW : ''}>
            {block.header.map((h, pos) => (
              <th
                key={headerKeys[pos]}
                className={`border-b border-divider ${compact ? 'px-1.5 py-1' : 'px-2 py-1.5'} text-left font-semibold text-title`}
              >
                {inline(h)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, rowPos) => {
            const lit = isLit(highlight, index, rowPos + 1)
            return (
              <tr key={rowKeys[rowPos]} {...litAttr(lit)} className={lit ? LIT_ROW : ''}>
                {row.map((cell, cellPos) => (
                  <td
                    key={cellKeyRows[rowPos]?.[cellPos]}
                    className={`border-b border-divider ${compact ? 'px-1.5 py-1' : 'px-2 py-1.5'} align-top`}
                  >
                    {inline(cell)}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** 标题标签。查表而不是嵌套三元——嵌套三元在 lint 里是错的。 */
const HEADING_TAG: Record<HeadingLevel, 'h2' | 'h3' | 'h4'> = { 2: 'h2', 3: 'h3', 4: 'h4' }

/** 标题字号。 */
const HEADING_SIZE: Record<HeadingLevel, string> = {
  2: 'text-[19px] leading-7',
  3: 'text-[17px] leading-7',
  4: 'text-[16px] leading-7',
}

/** 块的纯文本。用来派生稳定的 React key。 */
function blockTextOf(block: Block): string {
  switch (block.kind) {
    case 'heading':
    case 'paragraph':
      return block.text
    case 'ul':
    case 'ol':
      return block.items.join('\u0001')
    case 'table':
      return block.rows.map((r) => r.join('\u0001')).join('\u0002')
    case 'code':
      return block.code
    default:
      return ''
  }
}

export interface InlineTokensProps {
  text: string
  /** 渲染一个 token 里的纯文字（粗体里的文字也走它）。不传 = 原样输出。 */
  renderText?: (value: string) => ReactNode
}

/** 一段行内文本：切成粗体 / 行内代码 / 纯文字，文字部分交给 `renderText`。 */
export function InlineTokens({ text, renderText }: InlineTokensProps) {
  const tokens = parseInline(text)
  const tokenKeys = occurrenceKeys(tokens.map((t) => `${t.kind}:${t.value}`))
  return (
    <>
      {tokens.map((token, pos) => (
        <InlineTokenView key={tokenKeys[pos]} token={token} renderText={renderText} />
      ))}
    </>
  )
}

function InlineTokenView({
  token,
  renderText,
}: {
  token: InlineToken
  renderText: ((value: string) => ReactNode) | undefined
}) {
  // 行内代码里的内容原样显示，不交给 `renderText`——报告里 `` `data[1]` `` 的 [1]
  // 是数组下标，切成角标会让用户点到一个毫不相干的资料。
  if (token.kind === 'code') {
    return (
      <code className="rounded-[4px] bg-muted px-1 py-0.5 font-code text-[14px] text-title">
        {token.value}
      </code>
    )
  }
  const body = renderText ? renderText(token.value) : token.value
  // 粗体里的内容仍交给 `renderText`：模型写「**结论 [1] 成立**」是常见写法，加粗与角标不冲突。
  if (token.kind === 'bold') return <strong className="font-semibold text-title">{body}</strong>
  return body
}

/**
 * 流式光标：2px 宽、18px 高的实心绿竖条（画板 MacV3 段尾）。
 *
 * 设计稿里实心绿只给它和展开的角标用；规范明写「没有闪烁光标」，所以不闪。
 */
function Cursor() {
  return (
    <span
      aria-hidden="true"
      className="ml-0.5 inline-block h-[18px] w-0.5 rounded-[1px] bg-evidence align-[-3px]"
    />
  )
}
