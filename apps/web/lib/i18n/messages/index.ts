import type { Locale } from '../config'
import { en } from './en'
import { zhCN, type Messages } from './zh-CN'

declare module 'use-intl' {
  interface AppConfig {
    Locale: Locale
    Messages: Messages
  }
}

export type { Messages } from './zh-CN'

export const MESSAGES: Record<Locale, Messages> = { 'zh-CN': zhCN, en }
