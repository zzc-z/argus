/**
 * 把后端的重叠切片拼回可连续阅读的正文。
 *
 * 切片大小 512、重叠 64，相邻两片有一段文字是重复的；直接顺序拼接会读到重复句。
 * `start_offset` / `end_offset` 是**页内**偏移（不是全文偏移），所以去重只在同一页内做，
 * 换页就从头开始。
 */

import type { Chunk } from '@/lib/api/sources'
import { parseBlocks, type Block } from '@/lib/markdown/parse'

export interface StitchedSegment {
  chunkId: number
  /** 去掉与上一片重叠部分后的文本；可能为空串（整片都落在上一片里）。 */
  text: string
}

export interface StitchedPage {
  /** 页序（1 起）；null = 没有分页概念的资料（网页）。 */
  page: number | null
  segments: StitchedSegment[]
}

function byPageThenIndex(a: Chunk, b: Chunk): number {
  // null 页（网页）排在最前；一份资料里通常要么全是 null、要么全有值
  return (a.page ?? 0) - (b.page ?? 0) || a.chunk_index - b.chunk_index
}

/** 与上一片比较偏移：重叠就截掉重复的头，有缺口就补一个换行，首片原样。 */
function stitchGroup(group: readonly Chunk[]): StitchedSegment[] {
  return group.map((chunk, i) => {
    const prev = group[i - 1]
    if (!prev) return { chunkId: chunk.id, text: chunk.content }
    if (chunk.start_offset < prev.end_offset) {
      return { chunkId: chunk.id, text: chunk.content.slice(prev.end_offset - chunk.start_offset) }
    }
    if (chunk.start_offset > prev.end_offset) {
      return { chunkId: chunk.id, text: `\n${chunk.content}` }
    }
    return { chunkId: chunk.id, text: chunk.content }
  })
}

/**
 * 按页分组、组内按 `chunk_index` 排序，并去掉相邻切片的重叠部分。
 *
 * 不修改入参；O(n)（资料可能有十万级切片，不能在循环里反复展开数组）。
 */
export function stitchChunks(chunks: readonly Chunk[]): StitchedPage[] {
  const sorted = chunks.toSorted(byPageThenIndex)
  // 每个页组的起点下标：与前一片页序不同就是新组
  const starts = sorted.flatMap((chunk, i) => (i === 0 || chunk.page !== sorted[i - 1]?.page ? [i] : []))
  return starts.map((start, k) => {
    const group = sorted.slice(start, starts[k + 1] ?? sorted.length)
    return { page: group[0]?.page ?? null, segments: stitchGroup(group) }
  })
}

/** 某个切片在页文本里的字符区间 `[start, end)`。 */
export interface ChunkSpan {
  chunkId: number
  start: number
  end: number
}

/** 一页拼回完整文本，并记下每个切片落在哪段。 */
export interface PageText {
  text: string
  spans: ChunkSpan[]
}

/** 把一页的各段拼成整页文本（整页再交给 Markdown 解析，切片会切断表格 / 围栏，不能逐片解析）。 */
export function joinSegments(segments: readonly StitchedSegment[]): PageText {
  let offset = 0
  const spans = segments.map((seg) => {
    const start = offset
    offset += seg.text.length
    return { chunkId: seg.chunkId, start, end: offset }
  })
  return { text: segments.map((seg) => seg.text).join(''), spans }
}

/**
 * 解析后的位置：第 `block` 块里的第 `item` 个单元。
 * 列表 = 第几项；表格 = 表头 0、第 i 个数据行 i+1；其余块恒为 0。
 */
export interface BlockPos {
  block: number
  item: number
}

export interface BlockRange {
  from: BlockPos
  to: BlockPos
}

/** 「到这一块末尾」：`to` 退化时用，高亮整块。 */
const END_OF_BLOCK = Number.MAX_SAFE_INTEGER

/**
 * 字符偏移落在解析结果的哪个位置。
 *
 * `parseBlocks` 不带源码位置，所以把「从头到该偏移所在行末」的前缀再解析一次：
 * 最后一块就是该偏移所在的块，它是列表 / 表格时，已有的项数 / 行数就是单元序号。
 * 前缀里该块的类型与整页解析不一致（例如表头行的前缀还没有分隔行，会被当成段落）时，
 * 退到整块粒度（`from` 取块首、`to` 取块尾）。
 */
function posAt(text: string, blocks: readonly Block[], offset: number, edge: 'from' | 'to'): BlockPos {
  const eol = text.indexOf('\n', offset)
  const head = parseBlocks(text.slice(0, eol === -1 ? text.length : eol))
  const block = Math.max(0, head.length - 1)
  const partial = head.at(-1)
  const full = blocks[block]
  if (!partial || !full || partial.kind !== full.kind) {
    return { block, item: edge === 'from' ? 0 : END_OF_BLOCK }
  }
  if (partial.kind === 'ul' || partial.kind === 'ol') return { block, item: partial.items.length - 1 }
  if (partial.kind === 'table') return { block, item: partial.rows.length }
  return { block, item: 0 }
}

/**
 * 页文本里 `[start, end)` 这段对应解析结果里的哪些块（含列表项 / 表格行）。
 *
 * 切片边界不一定落在块边界上，所以结果是**块 / 项 / 行粒度**，不是逐字。
 * 区间只有空白（整片都落在上一片的重叠里）时，取该处所在的块。
 */
export function blockRangeOf(
  text: string,
  blocks: readonly Block[],
  span: { start: number; end: number },
): BlockRange | null {
  if (blocks.length === 0) return null
  const slice = text.slice(span.start, span.end)
  const hasContent = slice.trim() !== ''
  const from = hasContent ? span.start + slice.length - slice.trimStart().length : span.start
  const last = hasContent ? span.start + slice.trimEnd().length - 1 : span.start
  return { from: posAt(text, blocks, from, 'from'), to: posAt(text, blocks, last, 'to') }
}
