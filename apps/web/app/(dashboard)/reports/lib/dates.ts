/**
 * 研究记录页的日期分段与时间显示（本地时区）。
 *
 * 分段：今天 / 昨天 / 最近 7 天 / 本年按月 / 往年按年月——与常见的会话历史
 * 列表（ChatGPT、Kimi 的历史记录）一致，越近越细。
 */

import { formatClockLoose, formatMonthDaySpaced } from '@/lib/format/date'

const DAY_MS = 24 * 60 * 60 * 1000

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** 这条记录归哪一段。非法时间戳归「更早」。 */
export function dateBucketOf(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '更早'
  const today = startOfDay(now)
  const t = d.getTime()
  if (t >= today) return '今天'
  if (t >= today - DAY_MS) return '昨天'
  if (t >= today - 6 * DAY_MS) return '最近 7 天'
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1} 月`
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`
}

/** 行尾的时间：今天 / 昨天只写时刻，更早写日期。 */
export function rowTimeOf(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const bucket = dateBucketOf(iso, now)
  if (bucket === '今天' || bucket === '昨天') {
    return formatClockLoose(d)
  }
  return formatMonthDaySpaced(d)
}

/** 按段分组，保持输入顺序（输入已按时间倒序）。 */
export function groupByBucket<T>(items: readonly T[], isoOf: (item: T) => string): Array<{ bucket: string; items: T[] }> {
  const now = new Date()
  const buckets = [...new Set(items.map((item) => dateBucketOf(isoOf(item), now)))]
  return buckets.map((bucket) => ({
    bucket,
    items: items.filter((item) => dateBucketOf(isoOf(item), now) === bucket),
  }))
}
