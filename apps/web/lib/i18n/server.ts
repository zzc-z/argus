import { cookies } from 'next/headers'
import { createTranslator } from 'use-intl/core'

import { LOCALE_COOKIE, toLocale, type Locale } from './config'
import { MESSAGES } from './messages'

/** 只能在服务端（layout / page 的 generateMetadata）调用。 */
export async function getServerLocale(): Promise<Locale> {
  const cookieStore = await cookies()
  return toLocale(cookieStore.get(LOCALE_COOKIE)?.value)
}

/** 页签标题、description 等 metadata 用。 */
export async function getMetaTranslator() {
  const locale = await getServerLocale()
  return createTranslator({ locale, messages: MESSAGES[locale], namespace: 'meta' })
}
