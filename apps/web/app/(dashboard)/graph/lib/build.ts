/**
 * 知识图谱的数据：报告 + 引用 → 节点与连线。
 *
 * - 研究节点：一份报告一个（追问轮也是独立报告，标题取追问内容）
 * - 来源节点：一份资料一个（按 `source_id`）。有 url 的是公开网络来源（联网搜到后登记进资料表的），
 *   其余是用户自己的资料——与研究页来源卡的 `isPublicSource` 同一口径
 * - 连线：这份报告引用了这份资料；权重 = 引用的切片数之和（`cite_count`）
 * - 没被任何研究引用的资料也画出来（孤立节点），帮用户发现闲置资料
 *
 * 全量关系要逐份报告取 `citations`（N+1），所以页面只取最近若干份；
 * 一次返回全量的后端接口见 `docs/TODO-backend.md` BE-10。
 */

import type { ReportDetailV } from '@/lib/api/reports'
import type { SourceV } from '@/lib/api/sources'
import { splitQuestion } from '@/lib/research/threads'

export type NodeKind = 'research' | 'mine' | 'web'

/** 三类节点的名称在字典 `graph.kinds` 里的 key，渲染处用 `useTranslations('graph')` 取。 */
export const KIND_LABEL_KEY = {
  research: 'kinds.research',
  mine: 'kinds.mine',
  web: 'kinds.web',
} as const satisfies Record<NodeKind, string>

/** 三类节点的色点（筛选面板与详情列表用，与画布的填充色同一套 token）。 */
export const KIND_DOT: Record<NodeKind, string> = {
  research: 'bg-graph-research',
  mine: 'bg-graph-mine',
  web: 'bg-graph-web',
}

export interface GraphNode {
  id: string
  kind: NodeKind
  label: string
  /** 研究节点：报告 id。 */
  reportId?: number
  /** 来源节点：资料 id。 */
  sourceId?: number
  /** 公开网络来源的原文地址。 */
  url?: string
  /** 研究：创建时间；资料：上传 / 登记时间。 */
  createdAt?: string
  /** 连线权重之和：决定节点大小。 */
  weight: number
}

export interface GraphLink {
  id: string
  source: string
  target: string
  /** 这份报告引用这份资料的切片数之和。 */
  weight: number
}

export interface GraphData {
  nodes: GraphNode[]
  links: GraphLink[]
}

/** 详情抽屉占掉的画布右侧宽度（320 宽 + 两侧留白）。 */
export const DETAIL_INSET = 340

export const researchKey = (reportId: number) => `r:${reportId}`
export const sourceKey = (sourceId: number) => `s:${sourceId}`

function sumOf(values: readonly number[]): number {
  let total = 0
  for (const v of values) total += v
  return total
}

function totalWeight(links: readonly GraphLink[] | undefined): number {
  return sumOf((links ?? []).map((l) => l.weight))
}

export function buildGraph(reports: readonly ReportDetailV[], sources: readonly SourceV[]): GraphData {
  const links = reports.flatMap((report) => {
    const bySource = Map.groupBy(report.citations, (c) => c.source_id)
    return [...bySource].map(([sourceId, cites]) => ({
      id: `${report.id}-${sourceId}`,
      source: researchKey(report.id),
      target: sourceKey(sourceId),
      weight: sumOf(cites.map((c) => c.cite_count)),
    }))
  })
  const weightOf = Map.groupBy(links, (l) => l.target)
  const reportWeight = Map.groupBy(links, (l) => l.source)

  const researchNodes: GraphNode[] = reports.map((r) => {
    const { root, followUp } = splitQuestion(r.question)
    return {
      id: researchKey(r.id),
      kind: 'research',
      // 用户改过的标题优先；没改的追问轮仍显示追问内容。
      label: r.title ?? followUp ?? root,
      reportId: r.id,
      createdAt: r.created_at,
      weight: totalWeight(reportWeight.get(researchKey(r.id))),
    }
  })

  // 来源节点：先取引用里出现过的（标题以引用为准，资料改名后跟着变），
  // 再补资料库里没被引用的生效版本。
  const cited = new Map(
    reports.flatMap((r) =>
      r.citations.map((c) => {
        const version = c.version_label ? ` ${c.version_label}` : ''
        return [c.source_id, { title: `${c.title}${version}`, url: c.url }] as const
      }),
    ),
  )
  const sourceById = new Map(sources.map((s) => [s.id, s]))
  const citedNodes: GraphNode[] = [...cited].map(([id, c]) => ({
    id: sourceKey(id),
    kind: c.url ? 'web' : 'mine',
    label: c.title,
    sourceId: id,
    url: c.url || undefined,
    createdAt: sourceById.get(id)?.created_at,
    weight: totalWeight(weightOf.get(sourceKey(id))),
  }))
  const idleNodes: GraphNode[] = sources.flatMap((s) =>
    isIdle(s, cited)
      ? [
          {
            id: sourceKey(s.id),
            kind: s.url ? ('web' as const) : ('mine' as const),
            label: s.title,
            sourceId: s.id,
            url: s.url ?? undefined,
            createdAt: s.created_at,
            weight: 0,
          },
        ]
      : [],
  )

  return { nodes: [...researchNodes, ...citedNodes, ...idleNodes], links }
}

/** 闲置资料：生效版本、已建好索引、没有任何研究引用过。 */
function isIdle(source: SourceV, cited: ReadonlyMap<number, unknown>): boolean {
  return !cited.has(source.id) && source.is_active && source.status === 'indexed' && source.citation_count === 0
}

/** 每个节点直接相连的节点。 */
export function neighborsOf(data: GraphData): Map<string, Set<string>> {
  const map = new Map(data.nodes.map((n) => [n.id, new Set<string>()]))
  for (const l of data.links) {
    map.get(l.source)?.add(l.target)
    map.get(l.target)?.add(l.source)
  }
  return map
}

/** 节点半径：研究比资料大一档，引用越多越大。 */
export function radiusOf(node: GraphNode): number {
  return (node.kind === 'research' ? 9 : 5) + Math.sqrt(node.weight) * 1.6
}
