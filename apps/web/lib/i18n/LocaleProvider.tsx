'use client'

import { useRouter } from 'next/navigation'
import { useState, type ReactNode } from 'react'
import { IntlProvider } from 'use-intl'

import { LOCALE_COOKIE, type Locale } from './config'
import { MESSAGES } from './messages'
import { SetLocaleContext } from './setLocaleContext'

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365

/**
 * `initialLocale` 由根 layout 从 cookie 读出后传进来，服务端与客户端首帧一致，
 * 不会出现水合不匹配。切换时先改客户端状态（界面立即换语言），再 refresh 一次，
 * 让服务端渲染的部分（页签标题、`<html lang>`）按新 cookie 重出；不整页刷新。
 */
export function LocaleProvider({ initialLocale, children }: { initialLocale: Locale; children: ReactNode }) {
  const [locale, setLocaleState] = useState(initialLocale)
  const router = useRouter()

  const setLocale = (next: Locale) => {
    setLocaleState(next)
    document.documentElement.lang = next
    // oxlint-disable-next-line unicorn/no-document-cookie -- 要同步写入，保证紧接着的 refresh 请求就带上新值；cookieStore.set 是异步的
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`
    router.refresh()
  }

  return (
    <SetLocaleContext value={setLocale}>
      <IntlProvider locale={locale} messages={MESSAGES[locale]}>
        {children}
      </IntlProvider>
    </SetLocaleContext>
  )
}
