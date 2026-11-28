import type { ReactNode } from 'react'

import { AuthGuard } from './components/AuthGuard'
import { QuickKeys } from './components/QuickKeys'
import { NewShell } from './components/NewShell'

/**
 * Dashboard route group layout — 新外壳（侧边栏 + 内容面板）。
 *
 * **这个文件保持 Server Component。** 登录守卫需要读 `/me` 的运行期结果
 * （cookie 是 HttpOnly，服务端拿不到），所以它单独做成 client 子组件
 * `AuthGuard`，包在 chrome 外面——把整个 layout 降级成 client 只是为了让
 * 守卫跑起来，代价是侧边栏与顶栏的 CSS 全部进客户端 bundle，不值当。
 *
 * 登录页在 `(auth)` 这个**平级**的 route group 里，不受本守卫影响，
 * 不会出现「跳 login → 又被守卫弹回来」。
 */
export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard>
      <NewShell>{children}</NewShell>
      <QuickKeys />
    </AuthGuard>
  )
}
