'use client'

import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'

import { LEGACY_THEME_STORAGE_KEY, THEME_COOKIE, type Theme } from './config'
import { ThemeContext } from './themeContext'

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365

function writeThemeCookie(value: Theme) {
  // oxlint-disable-next-line unicorn/no-document-cookie -- 要同步写入，保证紧接着的请求（含切语言时的 refresh）就带上新值；cookieStore.set 是异步的
  document.cookie = `${THEME_COOKIE}=${value}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`
}

function applyTheme(next: Theme) {
  document.documentElement.dataset.theme = next
  writeThemeCookie(next)
}

// 旧值只在迁移时读一次，不需要订阅变化。
function unsubscribeNothing() {
  // 没有订阅，也就没有要退订的。
}

function subscribeNothing() {
  return unsubscribeNothing
}

function readLegacyDark(): Theme | null {
  return window.localStorage.getItem(LEGACY_THEME_STORAGE_KEY) === 'dark' ? 'dark' : null
}

/**
 * `initialTheme` 由根 layout 从 cookie 读出：服务端已经按它出了 `<html data-theme>`，
 * 客户端首帧与之一致，不闪也不会水合不匹配。为 null 表示还没有 cookie。
 *
 * 老用户迁移：改用 cookie 之前主题存在 localStorage。没有 cookie 时读一次旧值
 * （服务端快照为 null，水合后才取客户端值），并在 effect 里写成 cookie——
 * 只有升级后的第一次访问会补一次，之后都由服务端直出。
 */
export function ThemeProvider({ initialTheme, children }: { initialTheme: Theme | null; children: ReactNode }) {
  const [chosen, setChosen] = useState<Theme | null>(initialTheme)
  const legacy = useSyncExternalStore(
    subscribeNothing,
    () => (initialTheme === null ? readLegacyDark() : null),
    () => null,
  )
  const theme = chosen ?? legacy ?? 'light'

  useEffect(() => {
    if (chosen === null && legacy !== null) applyTheme(legacy)
  }, [chosen, legacy])

  // cookie 只在切换时写的话，max-age 从最后一次切换算起，一年后偏好会被静默重置；
  // 每次载入时按服务端读到的值重写一次，等于常用就一直有效。
  useEffect(() => {
    if (initialTheme !== null) writeThemeCookie(initialTheme)
  }, [initialTheme])

  const setTheme = (next: Theme) => {
    setChosen(next)
    applyTheme(next)
    // 用户做了新选择：旧的 localStorage 值作废。不删的话，cookie 日后被清或过期时，
    // 上面的迁移会把这个早已不用的旧值复活。
    window.localStorage.removeItem(LEGACY_THEME_STORAGE_KEY)
  }

  return <ThemeContext value={{ theme, setTheme }}>{children}</ThemeContext>
}
