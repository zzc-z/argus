import { createTranslator } from 'use-intl/core'

import { toLocale } from './config'
import { MESSAGES } from './messages'

/**
 * 给 React 之外的代码（`lib/api` 的 fetch 封装等）用的翻译器。
 *
 * 当前语言取自 `<html lang>`：LocaleProvider 切换时会同步改它，服务端首帧也按 cookie 设好了。
 * 在服务端调用时没有 document，回落到默认语言。
 */
export function getApiTranslator() {
  const locale = toLocale(typeof document === 'undefined' ? undefined : document.documentElement.lang)
  return createTranslator({ locale, messages: MESSAGES[locale], namespace: 'api' })
}
