'use client'

import type { Route } from 'next'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState, type ReactNode } from 'react'

import { UserMenu } from '@/app/(dashboard)/components/UserMenu'

import type { RecentResearch } from '../types'

/**
 * 新外壳的侧边栏。
 *
 * 逐项照设计稿 `docs/design/handoff/components/Sidebar.dc.html`（暗色对照
 * `dark/SidebarDark.dc.html`）：228px 宽、贴窗口边缘不浮动；从上到下是
 * 窗口按钮 + 收起、logo、「新研究 ⌘K」、三个导航项、最近研究、底栏
 * （头像 + 名字、设置、主题切换）。
 *
 * 画板里不在 tokens.css 的几个取值（新研究按钮的 72% 底、最近研究的
 * 文字色、头像底色等）补在 globals.css 的「侧边栏专用」变量里，亮暗两套。
 *
 * 图标：照搬画板的内联 SVG path（lucide 里没有完全同形的：资料库多一道环、
 * 报告的横线条数不同、齿轮形状不同），尺寸与线宽也照画板。
 */
export interface SidebarProps {
  /** 最近研究列表（由 AppShell 传入，页面负责取数）。 */
  recentResearch?: RecentResearch[]
}

const EMPTY_RECENT: RecentResearch[] = []

const NAV_ITEMS: ReadonlyArray<{ href: Route; icon: ReactNode; label: string }> = [
  {
    href: '/reports',
    label: '报告',
    icon: (
      <>
        <path d="M6 3h9l3 3v15H6z" />
        <path d="M9 10h6M9 14h6" />
      </>
    ),
  },
  {
    href: '/library',
    label: '资料库',
    icon: (
      <>
        <ellipse cx="12" cy="6" rx="7" ry="3" />
        <path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6" />
      </>
    ),
  },
]

/** 齿轮（画板原样 path）。 */
const GEAR_PATH =
  'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z'

/** 导航项与最近研究行共用的底样式（画板 `off`）。 */
const ROW =
  'flex items-center rounded-[9px] px-[11px] py-[7px] text-[13.5px] no-underline transition-colors duration-150 hover:bg-[color-mix(in_srgb,var(--text-title)_5%,transparent)]'

/** 选中态（画板 `on`）：半透明白底 + 顶部高光 + 发丝外圈 + 字重 500。 */
const ROW_ACTIVE =
  'aria-[current=page]:bg-sidebar-active aria-[current=page]:font-medium aria-[current=page]:text-title aria-[current=page]:shadow-sidebar-active'

export function Sidebar({ recentResearch = EMPTY_RECENT }: SidebarProps) {
  const pathname = usePathname()

  return (
    <aside
      aria-label="主导航"
      className="flex h-full min-h-[600px] w-sidebar shrink-0 flex-col bg-window px-2.5 pt-4 pb-3 text-title"
    >
      {/* 窗口按钮 + 收起侧边栏 */}
      <div className="flex items-center gap-2 px-2 pt-0.5 pb-[18px]">
        <WindowDot className="bg-window-close" />
        <WindowDot className="bg-window-minimize" />
        <WindowDot className="bg-window-zoom" />
        <span className="flex-1" />
        <button
          type="button"
          aria-label="收起侧边栏"
          className="flex h-7 w-7 items-center justify-center rounded-lg bg-transparent text-body-secondary"
        >
          <Icon size={17} strokeWidth={1.7}>
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <path d="M9 4v16" />
          </Icon>
        </button>
      </div>

      {/* logo */}
      <div className="flex items-center gap-[9px] px-2 pb-3.5">
        <span className="flex h-[22px] w-[22px] items-center justify-center rounded-md bg-btn-primary">
          <span className="h-1.5 w-1.5 rounded-full bg-sidebar-logo-dot" />
        </span>
        <span className="text-[15px] font-semibold tracking-[-0.01em]">Argus</span>
      </div>

      {/* 新研究 */}
      <Link
        href="/explore"
        className="mb-3 flex items-center gap-[9px] rounded-[11px] bg-sidebar-new px-[11px] py-2 text-[13.5px] text-title no-underline shadow-sidebar-new"
      >
        <Icon size={16} strokeWidth={2} className="text-body-secondary">
          <path d="M12 5v14M5 12h14" />
        </Icon>
        新研究
        <span className="ml-auto flex gap-[3px]">
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </span>
      </Link>

      {/* 导航：画板里三项紧挨着，没有间距 */}
      <nav className="flex flex-col">
        {NAV_ITEMS.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive(pathname, item.href) ? 'page' : undefined}
            className={`${ROW} gap-2.5 text-title ${ROW_ACTIVE}`}
          >
            <Icon size={17} strokeWidth={1.7} className="text-body-secondary">
              {item.icon}
            </Icon>
            {item.label}
          </Link>
        ))}
      </nav>

      {/* 最近研究：占满导航与底栏之间的空间，条目多了在这一块里自己滚
          （参考 Kimi 的「对话」区——平铺列表，不折叠）。 */}
      <div className="flex min-h-0 flex-1 flex-col">
        {recentResearch.length > 0 ? (
          <>
            <div className="px-[11px] pt-[18px] pb-1.5 text-[12px] font-semibold text-body-secondary">最近研究</div>
            <div className="flex min-h-0 flex-col overflow-y-auto [scrollbar-width:thin]">
              {recentResearch.map((item) => (
                <Link
                  key={item.href}
                  href={item.href as Route}
                  aria-label={item.fullTitle}
                  aria-current={isActive(pathname, item.href) ? 'page' : undefined}
                  className={`${ROW} shrink-0 gap-2 text-sidebar-recent ${ROW_ACTIVE}`}
                >
                  {item.running ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-evidence" /> : null}
                  {item.followUp ? (
                    <span className="shrink-0 rounded-[5px] bg-sidebar-kbd px-1 text-[12px] leading-[18px] text-body-secondary">
                      追问
                    </span>
                  ) : null}
                  <span className="truncate">{item.title}</span>
                </Link>
              ))}
            </div>
          </>
        ) : null}
      </div>

      {/* 底栏：头像 + 名字（点开是用户菜单，含通知中心与登出）、设置、主题 */}
      <div className="flex items-center gap-2.5 px-2.5 py-2">
        <UserMenu />
        <Link
          href="/settings"
          aria-label="设置"
          aria-current={isActive(pathname, '/settings') ? 'page' : undefined}
          className="ml-auto flex h-7 w-7 items-center justify-center rounded-lg text-body-secondary no-underline aria-[current=page]:bg-sidebar-active aria-[current=page]:text-title aria-[current=page]:shadow-sidebar-active"
        >
          <Icon size={16} strokeWidth={1.7}>
            <circle cx="12" cy="12" r="3" />
            <path d={GEAR_PATH} />
          </Icon>
        </Link>
        <ThemeButton />
      </div>
    </aside>
  )
}

/** 画板的线性图标外壳：24 视框、描边随 currentColor、圆头圆角。 */
function Icon({
  size,
  strokeWidth,
  className,
  children,
}: {
  size: number
  strokeWidth: number
  className?: string
  children: ReactNode
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  )
}

function WindowDot({ className }: { className: string }) {
  return <span aria-hidden="true" className={`h-3 w-3 rounded-full shadow-window-dot ${className}`} />
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-[5px] bg-sidebar-kbd px-[5px] font-[inherit] text-[11px] leading-[18px] text-body-secondary">
      {children}
    </kbd>
  )
}

/** localStorage 里存主题的键。与 components/common/ThemeToggle（登录页在用）同一个。 */
const THEME_KEY = 'argus.theme'

/**
 * 主题切换（画板底栏最右那个月亮）。
 *
 * 机制与 `components/common/ThemeToggle` 相同：读写 localStorage 的
 * `argus.theme`、往 `<html>` 上写 `data-theme`。不直接复用那个组件——
 * 它是 Material 图标 + 旧样式，登录页还在用，改它会连带改旧页面。
 */
function ThemeButton() {
  const [dark, setDark] = useState(false)

  useEffect(() => {
    const isDark = window.localStorage.getItem(THEME_KEY) === 'dark'
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light'
    // localStorage 只在浏览器侧可读，首帧只能先按亮色渲染、挂载后再同步。
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDark(isDark)
  }, [])

  const toggle = () => {
    const next = !dark
    setDark(next)
    document.documentElement.dataset.theme = next ? 'dark' : 'light'
    window.localStorage.setItem(THEME_KEY, next ? 'dark' : 'light')
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? '切换为亮色主题' : '切换为暗色主题'}
      className="flex h-7 w-7 items-center justify-center rounded-lg bg-transparent text-body-secondary"
    >
      {/* 画板亮暗两版都是月亮（暗色版是按 token 换色生成的），照画板。 */}
      <Icon size={16} strokeWidth={1.7}>
        <path d="M20 14A8 8 0 1 1 10 4a6 6 0 0 0 10 10z" />
      </Icon>
    </button>
  )
}

/** 当前路径是否命中这个导航项。 */
function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`)
}
