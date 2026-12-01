'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState, type ReactNode } from 'react'
import { IntlProvider } from 'use-intl'

import { LOCALE_COOKIE, type Locale } from './config'
import { MESSAGES } from './messages'
import { SetLocaleContext } from './setLocaleContext'

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365

function writeLocaleCookie(value: Locale) {
  // oxlint-disable-next-line unicorn/no-document-cookie -- 要同步写入，保证紧接着的 refresh 请求就带上新值；cookieStore.set 是异步的
  document.cookie = `${LOCALE_COOKIE}=${value}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`
}

/**
 * `initialLocale` 由根 layout 从 cookie 读出后传进来，服务端与客户端首帧一致，
 * 不会出现水合不匹配。切换时先改客户端状态（界面立即换语言），再 refresh 一次，
 * 让服务端渲染的部分（页签标题、`<html lang>`）按新 cookie 重出；不整页刷新。
 */
export function LocaleProvider({ initialLocale, children }: { initialLocale: Locale; children: ReactNode }) {
  const [locale, setLocaleState] = useState(initialLocale)
  const router = useRouter()

  // cookie 只在切换时写的话，max-age 从最后一次切换算起，一年后偏好会被静默重置；
  // 每次载入时按服务端读到的值重写一次，等于常用就一直有效。
  useEffect(() => {
    writeLocaleCookie(initialLocale)
  }, [initialLocale])

  const setLocale = (next: Locale) => {
    setLocaleState(next)
    document.documentElement.lang = next
    writeLocaleCookie(next)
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
