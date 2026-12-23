/**
 * 设置页的「服务状态」派生逻辑。
 *
 * 数据来自两个端点，这里只做组合，不重新拉：
 *   - `GET /settings/credentials` —— 每把密钥是不是你自己的（`masked_key_fields`）
 *   - `GET /settings/status` —— 向量索引规模（已嵌入切片 / 切片总数）
 *
 * 设计稿的总览要说清「用你的密钥」与「用共享密钥」的区别，所以按密钥来源判定，
 * 而不是只看后端的「配了没有」。
 */

import type { CredentialItemV, CredentialsV } from '@/lib/api/settings'

import type { VectorIndexDiagnostic } from './view'

/** 一项服务的状态：ok = 用你自己的密钥可用，shared = 用共享密钥可用，warn = 需要处理。 */
export type ServiceState = 'ok' | 'shared' | 'warn'

/** 状态一句话的字典 key（`settings.serviceStatus.*`）。 */
export type ServiceLabelKey = 'own' | 'shared' | 'none' | 'indexWarn' | 'ownIndexOk' | 'sharedIndexOk'

export interface ServiceSummary {
  state: ServiceState
  labelKey: ServiceLabelKey
}

/** 一把密钥的来历。 */
type KeyOrigin = 'own' | 'shared' | 'none'

const ORIGIN_SUMMARY: Record<KeyOrigin, ServiceSummary> = {
  own: { state: 'ok', labelKey: 'own' },
  shared: { state: 'shared', labelKey: 'shared' },
  none: { state: 'warn', labelKey: 'none' },
}

/**
 * 这把密钥是谁的。
 *
 * 后端 `masked_key_fields` 里的 key = 生效的那把不是用户自己配的
 * （共享默认或部署环境，前端只拿到占位串）。
 */
function keyOrigin(item: CredentialItemV, maskedFields: string[], field: string): KeyOrigin {
  if (!item.configured) return 'none'
  return maskedFields.includes(field) ? 'shared' : 'own'
}

export function summarizeModel(c: CredentialsV): ServiceSummary {
  return ORIGIN_SUMMARY[keyOrigin(c.anthropic_api_key, c.masked_key_fields, 'anthropic_api_key')]
}

/** 联网搜索有两个服务，配一个就能用：有一把是自己的就算「你的密钥」。 */
export function summarizeSearch(c: CredentialsV): ServiceSummary {
  const origins = new Set([
    keyOrigin(c.tavily_api_key, c.masked_key_fields, 'tavily_api_key'),
    keyOrigin(c.firecrawl_api_key, c.masked_key_fields, 'firecrawl_api_key'),
  ])
  const best = (['own', 'shared'] as const).find((origin) => origins.has(origin))
  return ORIGIN_SUMMARY[best ?? 'none']
}

/** 检索索引的健康度。unknown = 状态接口没取到。 */
export interface IndexHealth {
  state: 'ok' | 'warn' | 'unknown'
  /** 还没建立索引的切片数（state = warn 时才有意义）。 */
  pending: number
  /** 切片总数。 */
  total: number
}

export function indexHealth(diagnostic: VectorIndexDiagnostic | null): IndexHealth {
  if (!diagnostic) return { state: 'unknown', pending: 0, total: 0 }
  const { total, used } = diagnostic
  // 没有资料不算告警——还没有东西需要索引。
  if (total === 0 || used >= total) return { state: 'ok', pending: 0, total }
  return { state: 'warn', pending: total - used, total }
}

/** 资料检索服务：嵌入密钥 + 索引健康度。 */
export function summarizeRetrieval(c: CredentialsV, health: IndexHealth): ServiceSummary {
  const origin = ORIGIN_SUMMARY[keyOrigin(c.embedding_api_key, c.masked_key_fields, 'embedding_api_key')]
  if (origin.state === 'warn') return origin
  if (health.state === 'warn') return { state: 'warn', labelKey: 'indexWarn' }
  if (health.state === 'unknown') return origin
  return { state: origin.state, labelKey: origin.state === 'ok' ? 'ownIndexOk' : 'sharedIndexOk' }
}
