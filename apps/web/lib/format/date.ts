/**
 * 日期与时刻的统一格式化（本地时区）。
 *
 * 能用 `Intl.DateTimeFormat('zh-CN')` 产出的格式都走 Intl（formatter 模块级缓存），
 * 输出已与原手写版逐字对照过（Node 26 / ICU，三个时区、三年内每 37 分钟采样一次，零差异）。
 *
 * 非法输入统一返回空串——Intl 对 Invalid Date 会抛 RangeError，这里先挡掉。
 * 调用侧若需要别的兜底（原样返回、不显示），自己先判断再决定用不用返回值。
 */

type DateInput = Date | string

const MONTH_DAY = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' })
const YEAR_MONTH_DAY_SLASH = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric' })
const YEAR_MONTH_DAY_CN = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
// hourCycle 固定 h23：不然部分 ICU 会把 0 点写成 24:05。
const CLOCK = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const CLOCK_LOOSE = new Intl.DateTimeFormat('zh-CN', { hour: 'numeric', minute: '2-digit', hourCycle: 'h23' })

function toValidDate(value: DateInput): Date | null {
  const d = typeof value === 'string' ? new Date(value) : value
  return Number.isNaN(d.getTime()) ? null : d
}

/** `11月5日`（无空格）。 */
export function formatMonthDay(value: DateInput): string {
  const d = toValidDate(value)
  return d ? MONTH_DAY.format(d) : ''
}

/**
 * `11 月 5 日`（带空格）。
 *
 * 手写：`Intl` 产不出月日之间的空格，且不能用正则事后插空格（会依赖 ICU 的输出形态）。
 */
export function formatMonthDaySpaced(value: DateInput): string {
  const d = toValidDate(value)
  return d ? `${d.getMonth() + 1} 月 ${d.getDate()} 日` : ''
}

/** `2026/11/5`。 */
export function formatYearMonthDaySlash(value: DateInput): string {
  const d = toValidDate(value)
  return d ? YEAR_MONTH_DAY_SLASH.format(d) : ''
}

/** `2026年11月5日`。 */
export function formatYearMonthDay(value: DateInput): string {
  const d = toValidDate(value)
  return d ? YEAR_MONTH_DAY_CN.format(d) : ''
}

/** 补零的时刻：`09:05`。 */
export function formatClock(value: DateInput): string {
  const d = toValidDate(value)
  return d ? CLOCK.format(d) : ''
}

/** 小时不补零的时刻：`9:05`（分钟仍补零）。 */
export function formatClockLoose(value: DateInput): string {
  const d = toValidDate(value)
  return d ? CLOCK_LOOSE.format(d) : ''
}

/**
 * 日历日期 → `2026年11月28日`；非法值原样返回。
 *
 * 纯日期（`2026-11-28`，来源的发布日期常见）按字面拆，不经 Date：
 * `new Date('2026-11-28')` 是 UTC 零点，在西半球本地会变成前一天。
 */
export function formatCalendarDate(value: string): string {
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (plain) return `${plain[1]}年${Number(plain[2])}月${Number(plain[3])}日`
  return formatYearMonthDay(value) || value
}
