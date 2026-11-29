/**
 * 研究运行相关的接口（与 `apps/api/app/gateway/research.py` 对应）。
 *
 * 目前只放侧边栏要用的「最近一轮」；研究页的 SSE 与运行管理在
 * `explore/useRunSession.ts`，那边有自己的竞态与重连逻辑，不挪过来。
 */

import { API_BASE } from './client'

/** `GET /api/v1/research/runs/latest` 的返回。 */
export interface LatestRunV {
  run_id?: string
  question?: string
  /** 还在跑（刚跑完的一轮在服务端内存里留 30 分钟，靠这个区分）。 */
  running?: boolean
}

/**
 * 最近一轮研究。没有、未登录或请求失败都返回 null——调用方（侧边栏）把它当
 * 可选信息，拿不到不影响报告列表。
 *
 * **必须走 API_BASE**：前端在 3000 端口，后端在 8000，相对 URL 会打到 Next
 * 服务器（没有 proxy）→ 404。
 */
export async function fetchLatestRun(signal?: AbortSignal): Promise<LatestRunV | null> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/research/runs/latest`, {
      credentials: 'include',
      cache: 'no-store',
      signal,
    })
    return res.ok ? ((await res.json()) as LatestRunV) : null
  } catch {
    return null
  }
}
