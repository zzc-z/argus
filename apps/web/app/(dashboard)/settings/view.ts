/**
 * 设置页的视图常量与数据映射。
 *
 * 原本这里是一整份 `mock.ts`（假供应商、假向量索引进度、假用户资料）。
 * 假数据已删——现在这些值都来自后端：
 *   - 向量索引规模 → `GET /api/v1/settings/status`
 *
 * 这里只剩「后端字段 → 组件形状」的映射函数。映射放在这里而不是组件里，
 * 组件就只管渲染。（改版后左侧导航与个人资料横幅都没了，它们的映射一并删除。）
 *
 * Lives next to the route (per project convention).
 */

import type { VectorIndexV } from '@/lib/api/settings'

/* ── 向量索引诊断 ────────────────────────────────────────────────────── */

export interface VectorIndexDiagnostic {
  /** 已向量化的切片数。 */
  used: number
  /** 切片总数。 */
  total: number
  /** 已向量化的比例，0..1。 */
  ratio: number
}

/**
 * 后端 `VectorIndexV` → 侧栏诊断卡。
 *
 * 比例 = 已嵌入切片 / 切片总数。后端的 `embedded_chunk_count` 统计的是
 * **整个向量库**的向量数（向量表没有 user_id 列），而 `chunk_count` 是
 * 当前用户的——多用户部署下比例可能大于 1，所以条形图宽度封顶在 100%。
 */
export function toVectorIndexDiagnostic(v: VectorIndexV): VectorIndexDiagnostic {
  const total = v.chunk_count
  const used = v.embedded_chunk_count
  const ratio = total > 0 ? used / total : 0
  return {
    used,
    total,
    ratio,
  }
}
