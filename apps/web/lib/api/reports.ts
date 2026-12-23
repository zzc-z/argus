/**
 * 报告接口的前端镜像。
 *
 * 字段对齐后端 `apps/api/app/schemas/report.py` 的 `ReportSummaryV` /
 * `ReportDetailV` / `ReportCitationV`——改了那边必须同步改这里。
 *
 * ## 与 explore 的引用类型的关系
 *
 * `ReportCitationV` 比 explore 的 `ReferenceV`（`lib/api/sse.ts`）**少一个
 * `recall`**：那是检索召回来源（'向量+BM25' / '向量' / 'BM25'），只在那次
 * 流里有意义——历史报告里没有当时的检索现场。所以两边的引用不能直接
 * 互换类型，角标渲染要能接受 `recall` 缺失。
 */

import { apiFetch } from './client'
import type { FaithfulnessEventV } from './sse'

/** 报告引用的一个切片。与后端 `ReportCitationV` 一一对应。 */
export interface ReportCitationV {
  /** 角标编号，从 1 起，与正文里的 `[n]` 一一对应。 */
  n: number
  chunk_id: number
  source_id: number
  /** 0-based，展示时是「第 n+1 块」。 */
  chunk_index: number
  /** PDF 页码；null = 非 PDF。 */
  page: number | null
  /** 资料名。资料改名后历史报告会跟着变——那是对的。 */
  title: string
  /** 切片前 120 字。 */
  excerpt: string
  /** 该切片在这份报告里被引用了几次。 */
  cite_count: number
  /** 来源 URL。只有联网搜到的公开来源有；用户上传的资料是空串。 */
  url: string
  /**
   * 资料版本标记，如「第 2 版」。空串 = 无版本信息。
   *
   * 同名资料的引用角标在页面上长得一模一样——两份都叫「张建鹏简历.pdf」
   * 时，用户点角标才发现跳到了不同的原文。带这个标记才能分辨。
   *
   * **由后端算好**：拼法要跟「什么算一组」保持一致。
   */
  version_label: string
  /** 用户资料的上传时间（ISO 8601 UTC）。**后端待补（BE-4）**：有就显示。 */
  uploaded_at?: string
  /** 公开网页的发布日期；没有就不给。**后端待补（BE-4）**：有就显示。 */
  published_at?: string
  /** 来源出处。**后端未下发，见 `docs/TODO-backend.md`**；语义同 `ReferenceV.origin`。 */
  origin?: 'web' | 'upload' | 'url_import'
}

/** 报告摘要。列表页用——不含正文。 */
export interface ReportSummaryV {
  id: number
  /** 原始提问。 */
  question: string
  /**
   * 用户自定义标题。null = 没改过，这时显示原问题。
   *
   * **不会有空串**：后端把「去空白后为空」一律存成 null，所以只有
   * 「无标题」与「有标题」两种取值，界面不必单独判空串。
   */
  title: string | null
  /** 追问指向的父报告 id。null = 这是首轮，不是追问。 */
  parent_report_id: number | null
  /** 置顶时间（ISO 8601）。null = 没置顶。 */
  pinned_at: string | null
  session_id: string
  input_tokens: number
  output_tokens: number
  elapsed_ms: number
  created_at: string
  /** 写正文的模型名。null = 当时没存（加这个字段之前的报告）；旧后端不返回。 */
  model?: string | null
  /**
   * 这份报告是否被截断——正文不完整。
   *
   * 两种情况会置 true：流程中途崩溃（正文已生成但没跑完），或者撞到
   * 轮次上限被强制收尾。列表页要标出来，否则读者会当成完整报告。
   */
  truncated: boolean
  /**
   * 这份报告引用了多少个**切片**。
   *
   * 是切片数不是资料数——一份报告引同一份资料的 5 个切片算 5。
   * 后端用标量子查询算出来（避免列表页 N+1）。
   */
  citation_count: number
}

/** 报告详情。多了正文与引用表。 */
export interface ReportDetailV extends ReportSummaryV {
  /** 正文 markdown 原文。 */
  content: string
  citations: ReportCitationV[]
  /** 引用校验结论（BE-20）。null / 缺省 = 当时没存——不等于「全部有据」。 */
  faithfulness?: FaithfulnessEventV | null
}

/** 报告列表响应。`total` 是全量计数（不是本页条数）。 */
export interface ReportListV {
  items: ReportSummaryV[]
  total: number
  limit: number
  offset: number
}

/** 列出我的报告。后端默认 limit=20，按创建时间倒序。 */
export function fetchReports(
  params: { limit?: number; offset?: number; q?: string; pinned?: boolean } = {},
  signal?: AbortSignal,
): Promise<ReportListV> {
  const q = new URLSearchParams()
  if (params.limit != null) q.set('limit', String(params.limit))
  if (params.offset != null) q.set('offset', String(params.offset))
  // 搜索关键词：后端对标题与原问题做包含匹配。
  if (params.q) q.set('q', params.q)
  // 只在 true 时传——pinned=false 与不传语义相同，少传一个更清楚。
  if (params.pinned) q.set('pinned', 'true')
  const suffix = q.toString() ? `?${q}` : ''
  return apiFetch<ReportListV>(`/api/v1/reports${suffix}`, { signal })
}

/** 后端单页上限（`apps/api/app/gateway/reports.py` 的 `MAX_PAGE_SIZE`）。 */
const MAX_PAGE_SIZE = 100

export interface AllReportsV {
  reports: ReportSummaryV[]
  /** 报告总数超过了上限，`reports` 只是最近的那部分——页面要如实说明。 */
  truncated: boolean
}

/** `fetchAllReports` 最多取多少份。 */
export const ALL_REPORTS_CAP = 1000

/**
 * 逐页取回我的全部报告（最新在前），最多 `ALL_REPORTS_CAP` 份。
 *
 * 给概览这类要算全量统计的页面用。报告多了逐页拉会慢——后端汇总接口见
 * `docs/TODO-backend.md` BE-11，就绪后换掉。
 */
export async function fetchAllReports(
  signal?: AbortSignal,
  /** 第一页回来、知道总数时调用一次（加载提示要显示「正在汇总 N 次研究」）。 */
  onTotal?: (total: number) => void,
): Promise<AllReportsV> {
  const first = await fetchReports({ limit: MAX_PAGE_SIZE, offset: 0 }, signal)
  onTotal?.(first.total)
  const wanted = Math.min(first.total, ALL_REPORTS_CAP)
  // 第一页拿到总数后，剩下的页并发取（最多再发 9 个请求）。
  const offsets = Array.from({ length: Math.ceil(wanted / MAX_PAGE_SIZE) - 1 }, (_, i) => (i + 1) * MAX_PAGE_SIZE)
  const rest = await Promise.all(offsets.map((offset) => fetchReports({ limit: MAX_PAGE_SIZE, offset }, signal)))
  // 按偏移分页：取页期间新落盘一份，后面的页整体后移一位，边界那条会出现两次。按 id 去重。
  const unique = new Map([first, ...rest].flatMap((page) => page.items.map((r) => [r.id, r] as const)))
  return { reports: [...unique.values()].slice(0, ALL_REPORTS_CAP), truncated: first.total > ALL_REPORTS_CAP }
}

/** 取单份报告。仅限报告所有者——别人的 id 会 404。 */
export function fetchReport(reportId: number, signal?: AbortSignal): Promise<ReportDetailV> {
  return apiFetch<ReportDetailV>(`/api/v1/reports/${reportId}`, { signal })
}

/**
 * 删多份报告（一个会话的各轮）。返回删失败的份数——0 = 全部删掉。
 *
 * 用 `allSettled` 而不是 `all`：任一份失败时 `all` 整体 reject，已删掉的
 * 那些无从得知；这里能准确说出「删了几份、失败几份」。
 */
export async function deleteReports(reportIds: readonly number[]): Promise<number> {
  const results = await Promise.allSettled(reportIds.map((id) => deleteReport(id)))
  return results.filter((r) => r.status === 'rejected').length
}

/** 删一份报告。返回 204。 */
export function deleteReport(reportId: number): Promise<void> {
  return apiFetch<undefined>(`/api/v1/reports/${reportId}`, { method: 'DELETE' })
}

/**
 * 改报告标题。传空串 = 清除自定义标题，恢复显示原问题。
 *
 * 注意与 `deleteReport` 区分：那个是 `DELETE /api/v1/reports/{id}`，返回 204；
 * 这里改的是 `PATCH`，返回改完的摘要 JSON。
 */
export function renameReport(reportId: number, title: string): Promise<ReportSummaryV> {
  return apiFetch<ReportSummaryV>(`/api/v1/reports/${reportId}`, {
    method: 'PATCH',
    body: JSON.stringify({ title }),
  })
}

/**
 * 置顶。幂等——已置顶时后端不会改动原置顶时间。
 *
 * 与 `unpinReport` 的路径与方法不同（PUT vs DELETE），但都返回摘要 JSON。
 */
export function pinReport(reportId: number): Promise<ReportSummaryV> {
  return apiFetch<ReportSummaryV>(`/api/v1/reports/${reportId}/pin`, { method: 'PUT' })
}

/** 存疑句修正的结果。与后端 `DoubtFixResponse` 一一对应。 */
export interface DoubtFixResultV {
  /** false = 复核没过，正文与结论都没变，`reason` 说明为什么。 */
  fixed: boolean
  reason: string
  content: string
  faithfulness: FaithfulnessEventV
}

/**
 * 把一处存疑所在的句子收窄到原文支撑的程度（BE-22）。后端改写后复核，
 * 通过才替换并落库；没过返回 `fixed: false`，不是错误。
 */
export function fixReportDoubt(
  reportId: number,
  footnote: number,
  variant: number,
): Promise<DoubtFixResultV> {
  return apiFetch<DoubtFixResultV>(`/api/v1/reports/${reportId}/doubts/fix`, {
    method: 'POST',
    body: JSON.stringify({ footnote, variant }),
  })
}

/** 取消置顶。幂等。 */
export function unpinReport(reportId: number): Promise<ReportSummaryV> {
  return apiFetch<ReportSummaryV>(`/api/v1/reports/${reportId}/pin`, { method: 'DELETE' })
}
