export const LOCALES = ['zh-CN', 'en'] as const
export type Locale = (typeof LOCALES)[number]

export const DEFAULT_LOCALE: Locale = 'zh-CN'

// 语言偏好存 cookie 而不是 localStorage：根 layout 要在服务端读到它，
// 按用户的语言直接出 HTML，首屏才不会先闪一下默认语言。
export const LOCALE_COOKIE = 'argus.locale'

export function toLocale(value: string | undefined): Locale {
  return LOCALES.find((locale) => locale === value) ?? DEFAULT_LOCALE
}
