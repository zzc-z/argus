import { LoginForm } from '../LoginForm'
import { LoginPanel } from '../LoginPanel'

/**
 * 登录页（screens/login/Login.dc.html）：左侧深色说明面板 + 右侧表单。
 *
 * 从 `page.tsx` 拆出来，是因为 `page.tsx` 要导出 `generateMetadata`（服务端），而两侧都要客户端能力。
 * 设计稿左上角的窗口红黄绿按钮是画板模拟的系统窗口，网页里不画。
 */
export function LoginScreen() {
  return (
    <div className="flex min-h-dvh bg-panel font-ui text-body antialiased">
      <LoginPanel />
      <LoginForm />
    </div>
  )
}
