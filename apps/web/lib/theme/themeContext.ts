import { createContext, use } from 'react'

import type { Theme } from './config'

export interface ThemeContextValue {
  theme: Theme
  setTheme: (next: Theme) => void
}

export const ThemeContext = createContext<ThemeContextValue | null>(null)

export function useTheme() {
  const value = use(ThemeContext)
  if (!value) throw new Error('useTheme 必须在 ThemeProvider 内使用')
  return value
}
