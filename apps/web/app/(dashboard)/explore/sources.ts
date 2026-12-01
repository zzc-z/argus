/**
 * 引用表 → 来源展示信息的纯函数。
 *
 * 进度卡的来源胶囊、右栏的来源行、报告末尾的来源清单、悬停来源卡都要
 * 回答同样几个问题：这条来源是公开网络还是用户自己的资料？站点是谁？
 * 文件是什么类型？集中在这里，四处不会各认各的。
 *
 * 后端引用表（`ReferenceV`）没有「文件类型」与「站点」字段，只有 `title` 与
 * `url`（只有公开来源有 url）。所以：
 * - 有 url：按 host 认 GitHub / Qdrant，其余按普通网页；
 * - 没有 url（用户资料）：按标题的扩展名认文件类型，认不出就画成中性灰球，不猜。
 */

import type { ProgressSource } from '@/components/argus/ProgressCard'
import type { SourceIconProps } from '@/components/argus/SourceIcon'
import { safeHttpUrl } from '@/lib/safeUrl'

import type { Citation } from './constants'

/** 来源图标的两个维度：站点品牌 / 文件类型。 */
export type SourceIconSpec = Pick<SourceIconProps, 'kind' | 'sourceType'>

/** 从 URL 里取 host。取不到返回空串。 */
export function hostOfUrl(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

/** 站点名；取不到 host 时退回原 URL。 */
export function displayHostOf(url: string): string {
  return hostOfUrl(url) || url
}

/** 站点 + 路径（画板：`github.com/pgvector/pgvector`）。去掉协议与末尾斜杠。 */
export function displayUrl(url: string): string {
  try {
    const { host, pathname } = new URL(url)
    let path = pathname
    while (path.endsWith('/')) path = path.slice(0, -1)
    return `${host}${path}`
  } catch {
    return url
  }
}

/** 公开来源（联网搜索）带 URL；用户资料是文件，没有。 */
export function isPublicSource(citation: Citation): boolean {
  return citation.url != null && citation.url !== ''
}

/** 点引用的名字该去哪：原网页 / 资料库里的这份资料 / 哪也不去。 */
export type CitationTarget =
  | { kind: 'web'; href: string }
  | { kind: 'library'; sourceId: number }
  | { kind: 'none' }

/**
 * 引用名字的跳转目标，所有展示点（来源卡、存疑卡、来源清单）共用这一处判定。
 *
 * - `origin` 有值就以它为准：`upload` / `url_import` 是用户资料，去资料库；`web` 看 url。
 * - 没有 `origin`（后端暂未下发）：url 为空 = 用户资料；url 非空且是 http(s) = 网页。
 *   临时代价：「网址导入」的资料也带 url，会被当成网页。
 * - url 非空但不安全（`javascript:` 等）= none，不渲染链接。
 */
export function citationTargetOf(
  citation: Pick<Citation, 'url' | 'origin' | 'source_id'>,
): CitationTarget {
  if (citation.origin === 'upload' || citation.origin === 'url_import') {
    return { kind: 'library', sourceId: citation.source_id }
  }
  if (citation.origin === undefined && !citation.url) {
    return { kind: 'library', sourceId: citation.source_id }
  }
  const href = safeHttpUrl(citation.url)
  return href ? { kind: 'web', href } : { kind: 'none' }
}

/** 打开「资料预览」抽屉要的参数（对应 `SourcePreview` 的 props）。 */
export interface PreviewTarget {
  sourceId: number
  highlightChunkId: number
  /** 联网网页来源才有：正文只是搜索摘要，预览要如实说明。 */
  webSummary?: { url: string | null; title: string }
}

/**
 * 一条引用对应的预览参数。网页来源（判定同 `citationTargetOf`）带 `webSummary`；
 * url 不安全的网页来源 `url` 给 null，不渲染原网页链接。
 */
export function previewTargetOf(
  citation: Pick<Citation, 'url' | 'origin' | 'source_id' | 'chunk_id' | 'title'>,
): PreviewTarget {
  const target = citationTargetOf(citation)
  const base = { sourceId: citation.source_id, highlightChunkId: citation.chunk_id }
  if (target.kind === 'library') return base
  return {
    ...base,
    webSummary: { url: target.kind === 'web' ? target.href : null, title: citation.title },
  }
}

/** host 关键词 → 图标品牌。 */
const BRAND_OF = {
  github: 'github',
  qdrant: 'qdrant',
} as const satisfies Record<string, NonNullable<SourceIconProps['kind']>>

/** 品牌关键词的枚举（模块级常量，每次渲染都调，别每次新建）。 */
const BRAND_KEYS = Object.keys(BRAND_OF) as Array<keyof typeof BRAND_OF>

/** 扩展名 → `SourceIcon` 认的资料类型。 */
const FILE_TYPE_BY_EXT: Record<string, string> = {
  pdf: 'pdf',
  docx: 'docx',
  md: 'md',
  markdown: 'md',
  txt: 'txt',
  html: 'html',
  htm: 'html',
}

/** 站点品牌：host 里含已知关键词就认，否则按普通网页。 */
export function brandKindOf(url: string): NonNullable<SourceIconProps['kind']> {
  const host = hostOfUrl(url)
  for (const brand of BRAND_KEYS) {
    if (host.includes(brand)) return BRAND_OF[brand]
  }
  return 'web'
}

/** 标题的扩展名 → 文件类型。没有扩展名或认不出返回 undefined。 */
export function fileTypeOfTitle(title: string): string | undefined {
  if (!title.includes('.')) return undefined
  const ext = title.split('.').pop()?.toLowerCase() ?? ''
  return FILE_TYPE_BY_EXT[ext]
}

/** 一条引用该画哪种来源图标。 */
export function iconSpecOf(citation: Citation): SourceIconSpec {
  if (isPublicSource(citation)) return { kind: brandKindOf(citation.url ?? '') }
  const sourceType = fileTypeOfTitle(citation.title)
  return sourceType ? { sourceType } : { kind: 'web' }
}

/** 同一份资料被多个切片引用时只留第一条（引用表按编号升序）。 */
export function uniqueSources(citations: Citation[]): Citation[] {
  const seen = new Set<number>()
  const result: Citation[] = []
  for (const citation of citations) {
    if (seen.has(citation.source_id)) continue
    seen.add(citation.source_id)
    result.push(citation)
  }
  return result
}

/** 进度卡来源胶囊里叠放的小图标（按资料去重）。 */
export function toProgressSources(citations: Citation[]): ProgressSource[] {
  return uniqueSources(citations).map((citation) => ({
    key: `source-${citation.source_id}`,
    ...iconSpecOf(citation),
  }))
}

/** 正文里的角标：`[1]`、`[1][2]`、`[1,2]` 都认。 */
const FOOTNOTE_RE = /\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\]/g

/**
 * 引用按「在报告里首次出现」的顺序排。
 *
 * 引用表按编号升序，编号是检索时分配的，不一定等于正文出现的先后。
 * 来源清单要「按在报告里出现的顺序」（设计稿），所以按正文重排；
 * 检索到但正文没引用的排在最后——它们仍是「查阅过的来源」，数量要对得上进度卡。
 */
export function citationsByAppearance(text: string, citations: Citation[]): Citation[] {
  const byNumber = new Map(citations.map((citation) => [citation.n, citation]))
  const seen = new Set<number>()
  const ordered: Citation[] = []

  for (const match of text.matchAll(FOOTNOTE_RE)) {
    for (const part of (match[1] ?? '').split(',')) {
      const citation = byNumber.get(Number(part.trim()))
      if (!citation || seen.has(citation.n)) continue
      seen.add(citation.n)
      ordered.push(citation)
    }
  }

  const rest = citations.filter((citation) => !seen.has(citation.n))
  return [...ordered, ...rest]
}
