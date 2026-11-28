/**
 * 设置页的视图常量与数据映射。
 *
 * 原本这里是一整份 `mock.ts`（假供应商、假向量索引进度、假用户资料）。
 * 假数据已删——现在这些值都来自后端：
 *   - 供应商配置状态、向量索引规模 → `GET /api/v1/settings/status`
 *
 * 这里只剩「后端字段 → 组件形状」的映射函数。映射放在这里而不是组件里，
 * 组件就只管渲染。（改版后左侧导航与个人资料横幅都没了，它们的映射一并删除。）
 *
 * Lives next to the route (per project convention).
 */

import type { ProviderStatusV, VectorIndexV } from '@/lib/api/settings'

/* ── 供应商状态 ──────────────────────────────────────────────────────── */

export interface ProviderStatus {
  id: string
  name: string
  /** 配置是否就绪。后端 `configured`。 */
  configured: boolean
  /** 状态词，如 '已配置' / '未配置'。 */
  statusLabel: string
  /** 补充信息：缺失的密钥名、中转站地址等。 */
  metricLabel: string
  /** 状态点是否带脉冲动画——只给已配置的供应商。 */
  ping: boolean
}

/**
 * 后端 `ProviderStatusV` → 组件消费的形状。
 *
 * `detail` 是后端写给人看的一句话，形如 '已配置' /
 * '未配置 TAVILY_API_KEY' / '已配置（经中转站 https://llmapi.pro）'。
 * 卡片左侧已经有状态词了，所以这里把 detail 开头的状态词去掉，只留
 * 补充信息（'TAVILY_API_KEY' / '经中转站 https://llmapi.pro'）；
 * 去掉后为空（detail 就是 '已配置'）就退回显示能力 id。
 */
export function toProviderStatus(p: ProviderStatusV): ProviderStatus {
  const statusLabel = p.configured ? '已配置' : '未配置'
  const rest = p.detail.startsWith(statusLabel) ? p.detail.slice(statusLabel.length) : p.detail
  const metricLabel = rest.replace(/^[（(]\s*/, '').replace(/\s*[）)]$/, '').trim()
  return {
    id: p.id,
    name: p.name,
    configured: p.configured,
    statusLabel,
    metricLabel: metricLabel.length > 0 ? metricLabel : p.id,
    ping: p.configured,
  }
}

/* ── 向量索引诊断 ────────────────────────────────────────────────────── */

export interface VectorIndexDiagnostic {
  label: string
  statusLabel: string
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
    label: '向量索引状态',
    statusLabel: describeVectorIndex(total, used, ratio),
    used,
    total,
    ratio,
  }
}

/** 索引健康度的一句话描述。比例越高说明越接近「都嵌好了」。 */
function describeVectorIndex(total: number, used: number, ratio: number): string {
  if (total === 0) return '暂无资料'
  if (ratio >= 1) return '已就绪'
  if (used === 0) return '未开始'
  return '正在构建'
}
