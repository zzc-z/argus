export type Theme = 'light' | 'dark'

// 主题存 cookie 而不是 localStorage：根 layout 要在服务端读到它，直接出
// `<html data-theme>`，深色用户刷新时首屏才不会先闪一下浅色。
export const THEME_COOKIE = 'argus.theme'

// 改用 cookie 之前，主题存在 localStorage 的这个键里。只用于老用户的一次性迁移。
export const LEGACY_THEME_STORAGE_KEY = 'argus.theme'

/** cookie 值 → 主题；没有 cookie（或值非法）返回 null，由调用方决定默认值与是否迁移。 */
export function toTheme(value: string | undefined): Theme | null {
  if (value === 'dark' || value === 'light') return value
  return null
}
