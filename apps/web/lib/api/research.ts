/**
 * 研究运行相关的接口（与 `apps/api/app/gateway/research.py` 对应）。
 *
 * 目前只放侧边栏要用的「进行中的研究」；研究页的 SSE 与运行管理在
 * `explore/useRunSession.ts`，那边有自己的竞态与重连逻辑，不挪过来。
 */

import { API_BASE } from './client'

/** `GET /api/v1/research/runs/active` 的一项。 */
export interface ActiveRunV {
  run_id: string
  question: string
}

/**
 * 当前用户所有进行中的研究，最新的在前。未登录或请求失败都返回空列表——
 * 调用方（侧边栏）把它当可选信息，拿不到不影响报告列表。
 *
 * **必须走 API_BASE**：前端在 3000 端口，后端在 8000，相对 URL 会打到 Next
 * 服务器（没有 proxy）→ 404。
 */
export async function fetchActiveRuns(signal?: AbortSignal): Promise<ActiveRunV[]> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/research/runs/active`, {
      credentials: 'include',
      cache: 'no-store',
      signal,
    })
    if (!res.ok) return []
    const body = (await res.json()) as { items?: ActiveRunV[] }
    return body.items ?? []
  } catch {
    return []
  }
}
