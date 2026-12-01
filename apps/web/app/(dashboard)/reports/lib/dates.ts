/**
 * 研究记录页的日期分段与时间显示（本地时区）。
 *
 * 分段：今天 / 昨天 / 最近 7 天 / 本年按月 / 往年按年月——与常见的会话历史
 * 列表（ChatGPT、Kimi 的历史记录）一致，越近越细。
 */

import { createTranslator } from 'use-intl/core'

import { formatClockLoose, formatMonthDaySpaced } from '@/lib/format/date'
import type { Locale } from '@/lib/i18n/config'
import { MESSAGES } from '@/lib/i18n/messages'

const DAY_MS = 24 * 60 * 60 * 1000

type BucketKind = 'today' | 'yesterday' | 'last7Days' | 'thisYear' | 'pastYear'

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

function bucketKindOf(d: Date, now: Date): BucketKind {
  const today = startOfDay(now)
  const t = d.getTime()
  if (t >= today) return 'today'
  if (t >= today - DAY_MS) return 'yesterday'
  if (t >= today - 6 * DAY_MS) return 'last7Days'
  if (d.getFullYear() === now.getFullYear()) return 'thisYear'
  return 'pastYear'
}

/** 这条记录归哪一段。非法时间戳归「更早」。 */
export function dateBucketOf(iso: string, locale: Locale, now: Date = new Date()): string {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: 'research.dateBuckets' })
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return t('earlier')
  const kind = bucketKindOf(d, now)
  if (kind === 'thisYear' || kind === 'pastYear') {
    const values = {
      year: d.getFullYear(),
      month: d.getMonth() + 1,
      monthName: new Intl.DateTimeFormat(locale, { month: 'long' }).format(d),
    }
    return kind === 'thisYear' ? t('month', values) : t('yearMonth', values)
  }
  return t(kind)
}

/** 行尾的时间：今天 / 昨天只写时刻，更早写日期。 */
export function rowTimeOf(iso: string, locale: Locale, now: Date = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const kind = bucketKindOf(d, now)
  if (kind === 'today' || kind === 'yesterday') {
    return formatClockLoose(d, locale)
  }
  return formatMonthDaySpaced(d, locale)
}

/** 按段分组，保持输入顺序（输入已按时间倒序）。 */
export function groupByBucket<T>(
  items: readonly T[],
  isoOf: (item: T) => string,
  locale: Locale,
): Array<{ bucket: string; items: T[] }> {
  const now = new Date()
  const buckets = [...new Set(items.map((item) => dateBucketOf(isoOf(item), locale, now)))]
  return buckets.map((bucket) => ({
    bucket,
    items: items.filter((item) => dateBucketOf(isoOf(item), locale, now) === bucket),
  }))
}
