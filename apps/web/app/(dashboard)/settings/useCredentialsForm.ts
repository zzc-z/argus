'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'use-intl'

import type { SaveBarKind } from '@/components/argus'
import { saveCredentials, type CredentialsUpdate, type CredentialsV } from '@/lib/api/settings'

import { findModelIssue, isClaudeModel, providerOf, type ModelIssue } from './providers'

/**
 * 设置页的凭据表单状态（阶段 1C 重写后的展示层数据源）。
 *
 * ## 保存语义（沿用后端 `CredentialsUpdate` 的约定）
 *
 * | 前端发的 | 含义 |
 * |---|---|
 * | 有值 | 设成这个值 |
 * | `null` | **清空**这一项（回落到共享默认 / 部署默认） |
 * | 不发这个键 | 不改 |
 *
 * **只有用户动过的字段才提交**——`values` 里**有键** = 用户碰过这个
 * 输入框（`setValue` 只在用户输入时写它）。所以：
 *
 * - 有键且非空 → 发值
 * - 有键但空串 → 用户**主动清空** → 发 `null`
 * - 没键 → 没碰过 → 不发
 *
 * ⚠️ **主动清空必须发 `null`，不能发空串**：后端把空串当「没填」
 * 忽略，于是用户层里**旧的值原封不动保留**。典型后果：用户清空
 * 中转站地址、换上一把官方 key，保存后旧的中转站地址还在——那把
 * 官方 key 就被发到中转站，密钥外泄且界面无任何提示。
 *
 * ## 为什么不自己管 loading / error
 *
 * 取数在 `useCredentials`（三态分开），保存结果在保存条上（`SaveBar`）。
 * 本模块只管「用户改了什么」与「怎么把它变成一次请求」。
 */

/** key 字段 → 它配对的 base_url 字段。 */
const PAIRED_URL_FIELD: Record<string, string> = {
  anthropic_api_key: 'anthropic_base_url',
  embedding_api_key: 'embedding_base_url',
}

/**
 * 字段 → 后端回显的**当前值**。用来判断用户到底改没改。
 *
 * 没有这一层的话，用户把框里的值改回原样也算「一处改动」，
 * 保存条上写着「有 1 处改动未保存」，用户保存后后端说没变化——
 * 界面在骗人。
 */
const SAVED_VALUE: Record<string, (c: CredentialsV) => string> = {
  anthropic_api_key: (c) => c.anthropic_api_key_value ?? '',
  anthropic_base_url: (c) => c.anthropic_base_url_value ?? '',
  tavily_api_key: (c) => c.tavily_api_key_value ?? '',
  tavily_base_url: (c) => c.user_tavily_base_url ?? '',
  firecrawl_api_key: (c) => c.firecrawl_api_key_value ?? '',
  firecrawl_base_url: (c) => c.user_firecrawl_base_url ?? '',
  embedding_api_key: (c) => c.embedding_api_key_value ?? '',
  embedding_base_url: (c) => c.embedding_base_url_value ?? '',
  anthropic_complex_model: (c) => c.anthropic_complex_model,
  anthropic_default_model: savedSimpleModel,
  // 引用核对模型：与复杂任务模型相同时**显示「跟随复杂任务模型」**
  // （后端的回落链就是这样：用户配了 complex 而没配 critic 时，
  // critic 跟着 complex 走）。所以这里的「原值」是空串而不是模型名，
  // 否则界面一打开就会说「有 1 处改动」。
  anthropic_critic_model: (c) =>
    c.anthropic_critic_model === c.anthropic_complex_model ? '' : c.anthropic_critic_model,
}

/**
 * 简单任务模型的原值。复杂任务模型不是 Claude 时，后端让没填的简单任务模型跟着它走，
 * 所以两者相同就显示成「跟随」；是 Claude 时没填会用部署默认的名字，照实显示。
 */
function savedSimpleModel(c: CredentialsV): string {
  const follows =
    !isClaudeModel(c.anthropic_complex_model) &&
    c.anthropic_default_model === c.anthropic_complex_model
  return follows ? '' : c.anthropic_default_model
}

/** 改了其中任何一项才检查能不能保存：只改联网搜索时，不该被旧的模型配置拦住。 */
const MODEL_KEYS = new Set([
  'anthropic_api_key',
  'anthropic_base_url',
  'anthropic_complex_model',
  'anthropic_default_model',
  'anthropic_critic_model',
])

/** 有问题的那一项的输入框 id（见 `ModelSection`），点保存时把焦点带过去。 */
const ISSUE_FIELD_ID: Record<ModelIssue, string> = {
  workspaceId: 'model-url',
  modelName: 'm-complex',
}

export interface CredentialsFormOptions {
  /** 后端回显的凭据。null = 还没加载出来。 */
  credentials: CredentialsV | null
  /** 保存成功后调用（页面据此重拉两个端点）。 */
  onSaved: () => void
}

/** 一个输入框要的全部绑定。 */
export interface FieldBinding {
  value: string
  onChange: (value: string) => void
  onFocus?: () => void
  onBlur?: () => void
  /** 只在用户改过之后才有。 */
  onClear?: () => void
}

/** 「保存成功」「没有需要保存的改动」的提示停多久（毫秒）后自动收起。 */
const SAVED_VISIBLE_MS = 3000

export interface CredentialsForm {
  /** 真正改动过的字段数（保存条上「有 N 处改动未保存」）。 */
  dirtyCount: number
  /** 这一项真的改过吗。 */
  isChanged: (key: string) => boolean
  /** 模型服务里挡住保存的问题。null = 可以保存。 */
  modelIssue: ModelIssue | null
  /** 保存成功的次数。用来判断「测试连接」的结果是不是当前这份配置的。 */
  savedCount: number
  /**
   * 一个输入框的绑定。`prefill` 是后端回显的当前值——用户没动过时框里显示它；
   * 「放弃」把所有改动清掉，框就回到它（即后端最新值）。不传就用 `SAVED_VALUE` 里的原值。
   */
  bind: (key: string, prefill?: string) => FieldBinding
  /** 放弃全部改动，表单回到后端最新值。 */
  discard: () => void
  /** 保存。 */
  save: () => Promise<void>
  /** 保存条的状态。null = 不显示。 */
  barKind: SaveBarKind | null
  /** 保存失败的原因（保存条上显示）。 */
  failureReason: string | null
  /** 正在保存。 */
  saving: boolean
}

export function useCredentialsForm({
  credentials,
  onSaved,
}: CredentialsFormOptions): CredentialsForm {
  const t = useTranslations('settings')
  const [draft, setValues] = useState<Record<string, string>>({})
  // null = 没浮出保存条；其余四种对应设计稿的四种结果。
  const [result, setResult] = useState<SaveBarKind | null>(null)
  const [failureReason, setFailureReason] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [savedCount, setSavedCount] = useState(0)

  const values = dropStaleNames(draft, credentials)
  const changed = changedKeys(values, credentials)
  const modelIssue =
    credentials && changed.some((key) => MODEL_KEYS.has(key))
      ? findModelIssue(
          current(values, credentials, 'anthropic_base_url'),
          current(values, credentials, 'anthropic_complex_model'),
        )
      : null
  const maskedKeys = new Set(credentials?.masked_key_fields)

  // 「保存成功」「没有改动」的提示停几秒后自己收起。SaveBar 本身不带定时器。
  useEffect(() => {
    const timer = setTimeout(() => {
      if (result === 'saved' || result === 'nochange') setResult(null)
    }, SAVED_VISIBLE_MS)
    return () => clearTimeout(timer)
  }, [result])

  const setValue = (key: string, value: string) => {
    setValues((prev) => ({ ...prev, [key]: value }))
    setResult('dirty')
    setFailureReason(null)
  }

  const revertValue = (key: string) => {
    // 不写 `delete next[key]`——动态计算的键名删除被 oxlint 拦
    // （no-dynamic-delete）。filter 出不含它的项重建即可。
    setValues((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => k !== key)))
    setResult(null)
    setFailureReason(null)
  }

  const bind = (key: string, prefill?: string): FieldBinding => {
    const touched = key in values
    const value = values[key] ?? prefill ?? (credentials ? savedValue(credentials, key) : '')
    // 占位串（别人配的 key）：点进框就清空、失焦仍为空则恢复——
    // 不给用户在占位串上局部修改的机会（会改出半截假 key）。
    // 提交侧的兜底见 buildPayload。
    const masked = maskedKeys.has(key)
    return {
      value,
      onChange: (next) => setValue(key, next),
      onFocus: masked && !touched ? () => setValue(key, '') : undefined,
      onBlur: masked && touched && value.trim() === '' ? () => revertValue(key) : undefined,
      onClear: touched ? () => revertValue(key) : undefined,
    }
  }

  const discard = () => {
    setValues({})
    setResult(null)
    setFailureReason(null)
  }

  const save = async () => {
    if (!credentials || saving) return
    if (modelIssue) {
      document.querySelector<HTMLElement>(`#${ISSUE_FIELD_ID[modelIssue]}`)?.focus()
      return
    }
    const payload = buildPayload(values, changed, credentials)
    if (Object.keys(payload).length === 0) {
      setResult('nochange')
      return
    }
    setSaving(true)
    try {
      await saveCredentials(payload)
      setValues({})
      setFailureReason(null)
      setResult('saved')
      setSavedCount((prev) => prev + 1)
      onSaved()
    } catch (err) {
      // 保存失败要说出原因——保存条上直接显示它，改动还在，可以再试。
      // 空串 = 没有可用消息，兜底文案在下面按当前语言取（PITFALLS §43）。
      setFailureReason(err instanceof Error ? err.message : '')
      setResult('failed')
    } finally {
      setSaving(false)
    }
  }

  // 保存条：先看「结果态」，再看有没有改动。
  // 「保存成功」时 values 已清空，但结果态要留着给用户看。
  let barKind: SaveBarKind | null = null
  if (result === 'saved' || result === 'failed' || result === 'nochange') {
    barKind = result
  } else if (changed.length > 0) {
    barKind = 'dirty'
  }

  return {
    dirtyCount: changed.length,
    isChanged: (key) => changed.includes(key),
    modelIssue,
    savedCount,
    bind,
    discard,
    save,
    barKind,
    failureReason: failureReason === '' ? t('saveFailed') : failureReason,
    saving,
  }
}

/** 一项的原值（后端回显的）。 */
function savedValue(credentials: CredentialsV, key: string): string {
  return SAVED_VALUE[key]?.(credentials) ?? ''
}

/** 一项此刻的值：改过用改的，没改用原值。 */
function current(values: Record<string, string>, credentials: CredentialsV, key: string): string {
  return values[key] ?? savedValue(credentials, key)
}

const MODEL_NAME_KEYS = [
  'anthropic_complex_model',
  'anthropic_default_model',
  'anthropic_critic_model',
]

/**
 * 换服务商时，把没动过、新服务商又不认识的模型名清空：复杂任务模型要重新填，另外两个跟随它。
 *
 * 留着它们，研究会拿上一家的名字去请求新服务商，一定失败。Claude 的名字看新服务商有没有
 * Claude；其它名字只要换了一家就清（换到自定义地址不清，它可能是同一家的中转）。只在用户正在
 * 改地址或复杂任务模型时处理，打开页面不会凭空多出改动；用户自己输入的内容不动。
 */
function dropStaleNames(
  draft: Record<string, string>,
  credentials: CredentialsV | null,
): Record<string, string> {
  if (!credentials) return draft
  if (!('anthropic_base_url' in draft) && !('anthropic_complex_model' in draft)) return draft
  const next = providerOf(current(draft, credentials, 'anthropic_base_url'))
  const switched =
    next.id !== 'custom' && next.id !== providerOf(savedValue(credentials, 'anthropic_base_url')).id
  const stale = MODEL_NAME_KEYS.flatMap((key) => {
    const name = savedValue(credentials, key)
    const unknown = isClaudeModel(name) ? next.noClaude : switched
    return !(key in draft) && name !== '' && unknown ? [[key, ''] as const] : []
  })
  return { ...draft, ...Object.fromEntries(stale) }
}

/** 真正改动过的字段名。 */
function changedKeys(values: Record<string, string>, credentials: CredentialsV | null): string[] {
  if (!credentials) return []
  const maskedKeys = new Set(credentials.masked_key_fields)
  return Object.keys(values).filter((key) => {
    const original = savedValue(credentials, key)
    const typed = (values[key] ?? '').trim()
    // 占位串（别人配的 key）被清空 = 「保留原来的密钥」，不是改动；
    // 含 `•` 的值是占位串本身，不提交也就不算改动（与 buildPayload 同口径）。
    if (maskedKeys.has(key) && (typed === '' || typed.includes('•'))) return false
    return typed !== original.trim()
  })
}

/**
 * 用户改动 → 一次请求的 payload。
 *
 * `changed` 之外的键一律不发（后端收到就是「不改」）。
 */
function buildPayload(
  values: Record<string, string>,
  changed: string[],
  credentials: CredentialsV,
): CredentialsUpdate {
  const payload: CredentialsUpdate = {}
  const maskedKeys = new Set(credentials.masked_key_fields)

  for (const key of changed) {
    const trimmed = (values[key] ?? '').trim()
    // **占位串（含 `•`）和清空的掩码框都不提交**。占位串被提交会加密存成
    // 用户的 key，之后每次调用 401 而界面显示「已配置」。
    // 但掩码框里**填了新 key 必须提交**——那是用户在覆盖共享默认的 key。
    if (maskedKeys.has(key) && (trimmed === '' || trimmed.includes('•'))) continue
    payload[key as keyof CredentialsUpdate] = trimmed.length > 0 ? trimmed : null
  }

  // **换了复杂任务模型，显示「跟随」的另外两个要一起清空。**
  //
  // 「跟随」是按名字相同判断的，库里可能明着存了那个旧名字。不清的话页面写着跟随新模型，
  // 实际用的还是旧的。
  if ('anthropic_complex_model' in payload) {
    for (const key of ['anthropic_default_model', 'anthropic_critic_model'] as const) {
      if (current(values, credentials, key).trim() === '') payload[key] = null
    }
  }

  // **改了 key 就把它配对的 base_url 一起提交。**
  //
  // 后端要求 key 与 base_url 成对（见 services/credentials.py 的 `_pair`）：
  // 用户层只存 key 而不存 url 时，那把 key 会走官方端点——中转站的 key
  // 走到官方端点必然认证失败。
  //
  // ⚠️ **只用用户自己填过的 url**，不回退「当前生效的 url」（那可能是
  // 共享默认层 / 部署层的中转站——把用户的官方 key 发到那里就是密钥外泄）。
  // 用户没碰过 url 时**不提交**它：用户层没有 url 时 `_pair` 会让整层走
  // 用户层（key 走官方端点），这正是「用户只想用官方 key」的场景。
  const currentUrls: Record<string, string> = {
    anthropic_base_url: credentials.user_anthropic_base_url ?? '',
    embedding_base_url: credentials.user_embedding_base_url ?? '',
  }
  for (const [key, urlKey] of Object.entries(PAIRED_URL_FIELD)) {
    // 没提交这把 key → 不用配对；用户碰过这个 url 框 → 用它的值
    //（可能是空串＝清空，已在上面处理）
    if (!(key in payload) || urlKey in values) continue
    const currentValue = currentUrls[urlKey] ?? ''
    if (currentValue.trim().length > 0) {
      payload[urlKey as keyof CredentialsUpdate] = currentValue.trim()
    }
  }

  return payload
}
