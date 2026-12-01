/**
 * 概览页的统计：全部由报告列表在前端算出来。
 *
 * 数据源是 `GET /api/v1/reports` 逐页拉回的全量（`fetchAllReports`）；后端汇总接口
 * （`docs/TODO-backend.md` BE-11）就绪后换掉，这里的口径保持不变。
 *
 * 时间一律按**浏览器本地时区**分天——用户说的「今天」是他所在时区的今天。
 * 天的加减走日历（`addDays`），不按固定 24 小时：夏令时切换那天是 23 或 25 小时。
 */

import type { ReportSummaryV } from '@/lib/api/reports'
import { formatMonthDay } from '@/lib/format/date'

export type Range = '7d' | '30d' | 'all'

export const RANGES: ReadonlyArray<{ value: Range; label: string; days: number | null }> = [
  { value: '7d', label: '近 7 天', days: 7 },
  { value: '30d', label: '近 30 天', days: 30 },
  { value: 'all', label: '全部', days: null },
]

const DAY_MS = 86_400_000
/** 「全部」跨度超过这么多天时按周分桶，柱子才不会细成一条线。 */
const WEEKLY_THRESHOLD_DAYS = 60

function startOfDay(ms: number): number {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** 本地日历上往后 `days` 天的零点（负数往前）。 */
function addDays(ms: number, days: number): number {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime()
}

/** `ms` 所在的那天距 `origin`（某天零点）几天。夏令时造成的 ±1 小时靠四舍五入消掉。 */
function dayIndex(ms: number, origin: number): number {
  return Math.round((startOfDay(ms) - origin) / DAY_MS)
}

function timeOf(report: ReportSummaryV): number {
  return new Date(report.created_at).getTime()
}

/** 当前区间的起点（含），以及上一个同长区间的起点；「全部」没有上一个区间。 */
export function rangeStart(range: Range, now: number): { from: number | null; prevFrom: number | null } {
  const days = RANGES.find((r) => r.value === range)?.days ?? null
  if (days === null) return { from: null, prevFrom: null }
  const from = addDays(now, 1 - days)
  return { from, prevFrom: addDays(from, -days) }
}

/**
 * 统计区间的「现在」：页面打开的时刻，但不早于最新一份研究。浏览器时钟比服务端慢，
 * 或打开页面之后才落盘的研究，时间会晚于打开时刻，按打开时刻截断会把它漏掉。
 */
export function endOf(reports: readonly ReportSummaryV[], now: number): number {
  return Math.max(now, ...reports.map(timeOf))
}

export function between(reports: readonly ReportSummaryV[], from: number | null, to: number): ReportSummaryV[] {
  return reports.filter((r) => {
    const t = timeOf(r)
    return (from === null || t >= from) && t < to
  })
}

export interface Totals {
  count: number
  avgMs: number
  maxMs: number
  inputTokens: number
  outputTokens: number
  citations: number
}

function sum(values: readonly number[]): number {
  let total = 0
  for (const v of values) total += v
  return total
}

export function totalsOf(reports: readonly ReportSummaryV[]): Totals {
  const pick = (f: (r: ReportSummaryV) => number) => sum(reports.map(f))
  const elapsed = pick((r) => r.elapsed_ms)
  return {
    count: reports.length,
    avgMs: reports.length ? elapsed / reports.length : 0,
    maxMs: Math.max(0, ...reports.map((r) => r.elapsed_ms)),
    inputTokens: pick((r) => r.input_tokens),
    outputTokens: pick((r) => r.output_tokens),
    citations: pick((r) => r.citation_count),
  }
}

export interface Bucket {
  /** 桶起点（本地零点）。 */
  start: number
  /** 横轴与浮层上的说法：「11月5日」，按周时是「11月3日那周」。 */
  label: string
  runs: number
  inputTokens: number
  outputTokens: number
}

function dayLabel(ms: number): string {
  return formatMonthDay(new Date(ms))
}

/**
 * 分桶：区间内每天一个（没有研究的天也占位，柱状图才是连续的时间轴）；
 * 「全部」跨度太长时改成每周一个（周一起）。
 */
export function bucketsOf(reports: readonly ReportSummaryV[], range: Range, now: number): Bucket[] {
  const { from } = rangeStart(range, now)
  const earliest = Math.min(now, ...reports.map(timeOf))
  const first = startOfDay(from ?? earliest)
  const weekly = range === 'all' && dayIndex(now, first) + 1 > WEEKLY_THRESHOLD_DAYS
  const size = weekly ? 7 : 1
  // 按周时起点对齐到周一（getDay：周日 = 0）。
  const origin = weekly ? addDays(first, -((new Date(first).getDay() + 6) % 7)) : first
  const count = Math.floor(dayIndex(now, origin) / size) + 1

  const byBucket = Map.groupBy(reports, (r) => Math.floor(dayIndex(timeOf(r), origin) / size))
  return Array.from({ length: count }, (_, i) => {
    const start = addDays(origin, i * size)
    const rs = byBucket.get(i) ?? []
    return {
      start,
      label: weekly ? `${dayLabel(start)}那周` : dayLabel(start),
      runs: rs.length,
      inputTokens: sum(rs.map((r) => r.input_tokens)),
      outputTokens: sum(rs.map((r) => r.output_tokens)),
    }
  })
}

/** y 轴大致分几格。 */
const TARGET_STEPS = 4

/**
 * 柱状图 y 轴的刻度（从 0 起、等距、顶上留一成空）。
 *
 * 步长取整数的 1 / 2 / 5 × 10^n：次数和 Token 都是整数，刻度写成标签时不用再舍入，
 * 数字和网格线的位置才对得上。
 */
export function axisTicks(maxValue: number): number[] {
  const top = Math.max(1, maxValue * 1.1)
  const raw = Math.max(1, top / TARGET_STEPS)
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = ([1, 2, 5, 10].find((u) => u * pow >= raw) ?? 10) * pow
  return Array.from({ length: Math.ceil(top / step) + 1 }, (_, i) => i * step)
}

/** 「3 分 42 秒」「48 秒」。 */
export function durationText(ms: number): { value: string; unit: string }[] {
  const s = Math.round(ms / 1000)
  if (s < 60) return [{ value: String(s), unit: '秒' }]
  return [
    { value: String(Math.floor(s / 60)), unit: '分' },
    { value: String(s % 60).padStart(2, '0'), unit: '秒' },
  ]
}

/** Token 数的中文写法：「186 万」「8,420」。 */
export function tokenText(n: number): { value: string; unit: string } {
  if (n >= 10_000) return { value: (n / 10_000).toFixed(n >= 1_000_000 ? 0 : 1), unit: '万' }
  return { value: n.toLocaleString('zh-CN'), unit: '' }
}
