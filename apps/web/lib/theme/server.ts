import { cookies } from 'next/headers'

import { THEME_COOKIE, toTheme, type Theme } from './config'

/** 只能在服务端调用。没有 cookie 时返回 null（老用户待迁移，或从未切换过）。 */
export async function getServerTheme(): Promise<Theme | null> {
  const cookieStore = await cookies()
  return toTheme(cookieStore.get(THEME_COOKIE)?.value)
}
