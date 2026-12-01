/**
 * 检查器抽屉（「查看详情」）的载荷类型与构造函数。
 *
 * 从组件文件里拆出来：组件文件只导出组件，Fast Refresh 才能保住状态
 * （同一文件里混着导出普通函数时，改一行就整页重载）。
 */

import { createTranslator } from 'use-intl/core'

import type { Locale } from '@/lib/i18n/config'
import { MESSAGES } from '@/lib/i18n/messages'
import type { Citation } from './constants'

function inspectorTranslator(locale: Locale) {
  return createTranslator({ locale, messages: MESSAGES[locale], namespace: 'research.inspector' })
}

export interface InspectorPayload {
  title: string
  /**
   * 头部右侧的一行短标签（引用载荷放召回方式，如「向量+BM25」）。
   *
   * 刻意不叫 latency：它不是耗时。
   */
  meta: string
  jsonText: string
  /** 头部圆点：点开了某条引用时是 active，什么都没点时是 default。 */
  dotState: 'active' | 'default'
}

/** 原文区还没有结果：没点角标 / 正在拉。 */
type SourceTextPending = { kind: 'none' } | { kind: 'loading' }

/**
 * 原文区有结果了：拉到了 / 拉不到。
 *
 * 拉不到时**显式报错**而不是回退到 excerpt——用户分不清 120 字节选与全文。
 */
type SourceTextSettled =
  // `citation`：这段原文属于哪条引用，抽屉里的「查看全文」靠它打开资料预览。
  | { kind: 'ready'; title: string; body: string; citation?: Citation }
  | { kind: 'error'; message: string }

/**
 * 原文区的状态。刻意不用 `null` 表示「不显示」——那会和「正在加载」
 * 「拉取失败」混淆，而这几种要显示的东西完全不同。
 */
export type SourceTextState = SourceTextPending | SourceTextSettled

/** 尚未点开任何东西时的空载荷。没有默认快照——那只能编。 */
export function emptyInspectorPayload(locale: Locale): InspectorPayload {
  const t = inspectorTranslator(locale)
  return {
    title: t('emptyTitle'),
    meta: '',
    jsonText: JSON.stringify({ hint: t('emptyHint') }, null, 2),
    dotState: 'default',
  }
}

/** 从点开的引用角标构造载荷。 */
export function buildCitationPayload(citation: Citation, locale: Locale): InspectorPayload {
  const t = inspectorTranslator(locale)
  return {
    title: t('citationTitle', { n: citation.n }),
    meta: citation.url
      ? t('recallPublic', { recall: citation.recall })
      : t('recall', { recall: citation.recall }),
    dotState: 'active',
    jsonText: JSON.stringify(
      {
        citation_no: citation.n,
        source_id: citation.source_id,
        chunk_id: citation.chunk_id,
        // 后端下发的 chunk_index 是 0-based，展示时人读的是「第 n+1 块」。
        chunk_label: t('chunkLabel', { index: citation.chunk_index + 1 }),
        // 纯文本按 \f 分页时 page 也有值，所以它不是「PDF 专属」——
        // 原文区优先用 page，这里保留原值供排查时对照。
        page: citation.page,
        source_title: citation.title,
        // 版本标记：同名资料的引用角标在页面上长得一模一样，
        // 带这个字段才分辨得出跳到的是哪一份。
        version_label: citation.version_label ?? '',
        recall: citation.recall,
        // 公开来源（联网搜索）的 URL——用户要知道「这个数字是哪来的」。
        // 用户上传的资料没有 URL，空串。
        source_url: citation.url ?? '',
        excerpt: citation.excerpt,
      },
      null,
      2,
    ),
  }
}
