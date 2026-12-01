import { createContext, use } from 'react'

import type { Locale } from './config'

export const SetLocaleContext = createContext<((next: Locale) => void) | null>(null)

export function useSetLocale() {
  const setLocale = use(SetLocaleContext)
  if (!setLocale) throw new Error('useSetLocale 必须在 LocaleProvider 内使用')
  return setLocale
}
