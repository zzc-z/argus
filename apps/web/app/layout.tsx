import type { Metadata } from 'next'
import { Geist, Instrument_Sans, Inter, JetBrains_Mono } from 'next/font/google'
import { MotionProvider } from '@/components/shell/MotionProvider'
import { getMetaTranslator, getServerLocale } from '@/lib/i18n/server'
import { LocaleProvider } from '@/lib/i18n/LocaleProvider'
import { getServerTheme } from '@/lib/theme/server'
import { ThemeProvider } from '@/lib/theme/ThemeProvider'
import { NotificationsProvider } from '@/lib/notifications'
import { UserProvider } from '@/lib/auth'
import './globals.css'

const geist = Geist({
  subsets: ['latin'],
  variable: '--font-geist',
  display: 'swap',
})

// Instrument Sans 是改版设计稿的拉丁字母与数字字体
//（docs/design/handoff/tokens/tokens.css 的 --font-sans）。
// 中文回落到苹方 / 思源黑体，见 globals.css 的 --font-ui。
//
// 声明位置受 Next 16 约束：next/font/google 全项目只能有一个导入入口，
// 与下面 Geist / Inter / JetBrains_Mono 同处这个文件。
const instrumentSans = Instrument_Sans({
  subsets: ['latin'],
  variable: '--font-instrument',
  display: 'swap',
  weight: ['400', '500', '600'],
})

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
})

// Inter 是 explore 页的 UI 主字体。
//
// **必须在这里声明，不能在 explore/page.tsx 里另起一个 next/font/google
// 导入。** Next 16 规定 `next/font/google` 全项目只能有**一个**导入入口
// （字体内联模块由它统一生成，多个入口会报
// "next/font/google queries have exactly one entry"，
// 页面直接 500）。
//
// 之前 explore/page.tsx 自己 import 了 Inter —— 那时能用，是因为
// 依赖版本较旧；升级到 Next 16.3.8 后就变成 500。
const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
  weight: ['400', '500', '600'],
})

// 用 template：子路由的 title 会顶在前面，只有 login 页自己需要完整标题。
// 按 cookie 里的语言出标题；切换语言时 LocaleProvider 会 refresh，标题随之更新。
export async function generateMetadata(): Promise<Metadata> {
  const t = await getMetaTranslator()
  return {
    title: { default: t('title'), template: '%s | Argus' },
    description: t('description'),
  }
}

// 读 cookie 会让全站改为按请求渲染。这是有意的：语言与主题要在服务端就定下来，
// 首屏 HTML 才是用户选的语言与主题（不闪）；页面都要登录后才能用，静态预渲染本来收益就低。
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [locale, theme] = await Promise.all([getServerLocale(), getServerTheme()])
  return (
    <html
      lang={locale}
      data-theme={theme ?? 'light'}
      className={`${geist.variable} ${jetbrainsMono.variable} ${inter.variable} ${instrumentSans.variable} h-full`}
    >
      {/* 字体已由上方 next/font 的 geist / jetbrainsMono 变量注入。
          不要再加 Google Fonts 的 <link>——那会重复请求一次，
          并绕过 next/font 的自托管与预加载优化。 */}
      <body className="min-h-screen bg-(--token-background) text-(--token-on-background) antialiased">
        <LocaleProvider initialLocale={locale}>
          <ThemeProvider initialTheme={theme}>
            <UserProvider>
              <NotificationsProvider>
                <MotionProvider>{children}</MotionProvider>
              </NotificationsProvider>
            </UserProvider>
          </ThemeProvider>
        </LocaleProvider>
      </body>
    </html>
  )
}
