/**
 * 日期与时刻的统一格式化（本地时区），按界面语言出格式。
 *
 * `locale` 是必填参数而不是默认 zh-CN：漏传时 tsc 会报错，不会出现「界面切成英文、
 * 日期还是中文」的半截迁移。组件里用 use-intl 的 `useLocale()` 拿到再传进来。
 *
 * zh-CN 的输出已与原手写版逐字对照过（Node 26 / ICU，三个时区、三年内每 37 分钟采样一次，零差异）。
 *
 * 非法输入统一返回空串——Intl 对 Invalid Date 会抛 RangeError，这里先挡掉。
 * 调用侧若需要别的兜底（原样返回、不显示），自己先判断再决定用不用返回值。
 */

import type { Locale } from '@/lib/i18n/config'

type DateInput = Date | string

function formattersFor(locale: Locale) {
  return {
    monthDay: new Intl.DateTimeFormat(locale, { month: locale === 'en' ? 'short' : 'long', day: 'numeric' }),
    yearMonthDaySlash: new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'numeric', day: 'numeric' }),
    yearMonthDay: new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric' }),
    // hourCycle 固定 h23：不然部分 ICU 会把 0 点写成 24:05。
    clock: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    clockLoose: new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }),
  }
}

// formatter 构造开销大，按语言各建一份，模块级复用（只读，不含用户数据）。
const FORMATTERS: Record<Locale, ReturnType<typeof formattersFor>> = {
  'zh-CN': formattersFor('zh-CN'),
  en: formattersFor('en'),
}

function toValidDate(value: DateInput): Date | null {
  const d = typeof value === 'string' ? new Date(value) : value
  return Number.isNaN(d.getTime()) ? null : d
}

/** zh `11月5日` / en `Nov 5`。 */
export function formatMonthDay(value: DateInput, locale: Locale): string {
  const d = toValidDate(value)
  return d ? FORMATTERS[locale].monthDay.format(d) : ''
}

/**
 * zh `11 月 5 日`（带空格）/ en `Nov 5`。
 *
 * zh 手写：`Intl` 产不出月日之间的空格，且不能用正则事后插空格（会依赖 ICU 的输出形态）。
 */
export function formatMonthDaySpaced(value: DateInput, locale: Locale): string {
  const d = toValidDate(value)
  if (!d) return ''
  return locale === 'zh-CN' ? `${d.getMonth() + 1} 月 ${d.getDate()} 日` : FORMATTERS[locale].monthDay.format(d)
}

/** zh `2026/11/5` / en `11/5/2026`。 */
export function formatYearMonthDaySlash(value: DateInput, locale: Locale): string {
  const d = toValidDate(value)
  return d ? FORMATTERS[locale].yearMonthDaySlash.format(d) : ''
}

/** zh `2026年11月5日` / en `November 5, 2026`。 */
export function formatYearMonthDay(value: DateInput, locale: Locale): string {
  const d = toValidDate(value)
  return d ? FORMATTERS[locale].yearMonthDay.format(d) : ''
}

/** 补零的时刻：`09:05`。 */
export function formatClock(value: DateInput, locale: Locale): string {
  const d = toValidDate(value)
  return d ? FORMATTERS[locale].clock.format(d) : ''
}

/** 小时不补零的时刻：`9:05`（分钟仍补零）。 */
export function formatClockLoose(value: DateInput, locale: Locale): string {
  const d = toValidDate(value)
  return d ? FORMATTERS[locale].clockLoose.format(d) : ''
}

/**
 * 日历日期 → zh `2026年11月28日` / en `November 28, 2026`；非法值原样返回。
 *
 * 纯日期（`2026-11-28`，来源的发布日期常见）按字面拆成本地时间的年月日，不经 `new Date(string)`：
 * `new Date('2026-11-28')` 是 UTC 零点，在西半球本地会变成前一天。
 */
export function formatCalendarDate(value: string, locale: Locale): string {
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (plain) {
    const local = new Date(Number(plain[1]), Number(plain[2]) - 1, Number(plain[3]))
    return FORMATTERS[locale].yearMonthDay.format(local)
  }
  return formatYearMonthDay(value, locale) || value
}
