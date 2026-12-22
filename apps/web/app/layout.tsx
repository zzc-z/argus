import type { Metadata } from 'next'
import localFont from 'next/font/local'
import { MotionProvider } from '@/components/shell/MotionProvider'
import { getMetaTranslator, getServerLocale } from '@/lib/i18n/server'
import { LocaleProvider } from '@/lib/i18n/LocaleProvider'
import { getServerTheme } from '@/lib/theme/server'
import { ThemeProvider } from '@/lib/theme/ThemeProvider'
import { NotificationsProvider } from '@/lib/notifications'
import { UserProvider } from '@/lib/auth'
import './globals.css'

// Instrument Sans 是改版设计稿的拉丁字母与数字字体
//（docs/design/handoff/tokens/tokens.css 的 --font-sans）。
// 中文回落到苹方 / 思源黑体，见 globals.css 的 --font-ui。
//
// ## 为什么用本地字体而不是 next/font/google
//
// next/font/google 在 `next build` 时要联网下载字体，两种失败都实测过：
// - CI 2026-12-09（381c51c）：Turbopack 构建报
//   "Can't resolve '@vercel/turbopack-next/internal/font/google/font'"，
//   与 docs/LOCAL-DEV.md §1.1 记录的 dev 下的 500 是同一个 bug
// - 本机：fonts.googleapis.com 时通时不通，webpack 构建报
//   "Failed to fetch `Inter` from Google Fonts"
// 字体文件随 @fontsource-variable/* 进 lockfile，构建不再联网。
// 都用 wght 轴的可变字体，一个文件覆盖所需字重。
//
// 原来还加载过 Geist / Inter，但没有任何地方引用 --font-geist / --font-inter；
// globals.css 里字面写的 'Geist' 也引用不到——next/font 会把 font-family
// 哈希成不可猜的名字（next-font-loader/postcss-next-font.js），只能经变量用。
// 所以不再加载它们，外观不变。
const instrumentSans = localFont({
  src: '../node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2',
  variable: '--font-instrument',
  display: 'swap',
  weight: '400 700',
})

// 旧页的等宽数字（PageHeader / SegmentedTab）经 var(--font-jetbrains-mono) 引用。
const jetbrainsMono = localFont({
  src: '../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
  variable: '--font-jetbrains-mono',
  display: 'swap',
  weight: '100 800',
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
    // suppressHydrationWarning：翻译、深色模式一类浏览器扩展会在 React 接管前给 <html> 加属性，
    // 开发环境因此报水合不一致。只对 <html> 自身的属性生效，子树里的不一致照常报。
    <html
      suppressHydrationWarning
      lang={locale}
      data-theme={theme ?? 'light'}
      className={`${instrumentSans.variable} ${jetbrainsMono.variable} h-full`}
    >
      {/* 字体已由上方 next/font/local 的 instrumentSans / jetbrainsMono 变量注入。
          不要再加 Google Fonts 的 <link>——构建与运行都不该依赖外网字体。 */}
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
