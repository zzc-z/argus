/**
 * 耗时格式化。
 *
 * 单独一个文件而不是放在 page.tsx 里：page.tsx 与 steps.ts 都要用它，
 * 放一起会形成循环依赖。
 */

import { createTranslator } from 'use-intl/core'

import type { Locale } from '@/lib/i18n/config'
import { MESSAGES } from '@/lib/i18n/messages'

/**
 * 把毫秒格式化成耗时文案。
 *
 * 小于 100 毫秒时显示「<0.1s」而不是「0.0s」——「0.0s」读起来像
 * 「没跑」，而实际是跑了但很快。
 */
export function formatElapsed(ms: number): string {
  const seconds = ms / 1000
  return seconds < 0.1 ? '<0.1s' : `${seconds.toFixed(1)}s`
}

/**
 * 「分:秒」时钟格式，用于进度卡步骤右侧与进行中的标题行计时（画板：`0:18`、`2:31`）。
 *
 * 向下取整到秒——计时是「已经过了多久」，不能比真实值多。
 */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** 完成态的总用时（画板：「用时 4 分 12 秒」）。不足一分钟只写秒，整分钟不写「0 秒」。 */
export function formatDuration(ms: number, locale: Locale): string {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: 'research.duration' })
  const total = Math.max(0, Math.round(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  if (minutes === 0) return t('seconds', { seconds })
  if (seconds === 0) return t('minutes', { minutes })
  return t('minutesSeconds', { minutes, seconds })
}
