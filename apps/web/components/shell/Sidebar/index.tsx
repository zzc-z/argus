'use client'

import type { Route } from 'next'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState, type ReactNode } from 'react'
import { Database, FileText, Moon, PanelLeft, Plus, Rss, Settings, Sun, type LucideIcon } from 'lucide-react'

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
 * 图标：画板是内联 SVG（17px、线宽 1.7），这里用形状一致的 lucide 图标、
 * 同样的尺寸与线宽。
 */
export interface SidebarProps {
  /** 最近研究列表（由 AppShell 传入，页面负责取数）。 */
  recentResearch?: RecentResearch[]
}

const EMPTY_RECENT: RecentResearch[] = []

const NAV_ITEMS: ReadonlyArray<{ href: Route; icon: LucideIcon; label: string }> = [
  { href: '/reports', icon: FileText, label: '报告' },
  { href: '/library', icon: Database, label: '资料库' },
  { href: '/topics', icon: Rss, label: '主题订阅' },
]

/** 导航项与最近研究行共用的底样式（画板 `off`）。 */
const ROW = 'flex items-center rounded-[9px] px-[11px] py-[7px] text-[13.5px] no-underline'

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
          <PanelLeft aria-hidden="true" size={17} strokeWidth={1.7} />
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
        <Plus aria-hidden="true" size={16} strokeWidth={2} className="text-body-secondary" />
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
            <item.icon aria-hidden="true" size={17} strokeWidth={1.7} className="text-body-secondary" />
            {item.label}
          </Link>
        ))}
      </nav>

      {/* 最近研究 */}
      {recentResearch.length > 0 ? (
        <>
          <div className="px-[11px] pt-[18px] pb-1.5 text-[12px] font-semibold text-body-secondary">最近研究</div>
          <div className="flex flex-col">
            {recentResearch.map((item) => (
              <Link
                key={item.href}
                href={item.href as Route}
                aria-current={isActive(pathname, item.href) ? 'page' : undefined}
                className={`${ROW} gap-2 text-sidebar-recent ${ROW_ACTIVE}`}
              >
                {item.running ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-evidence" /> : null}
                <span className="truncate">{item.title}</span>
              </Link>
            ))}
          </div>
        </>
      ) : null}

      <div className="flex-1" />

      {/* 底栏：头像 + 名字（点开是用户菜单，含通知中心与登出）、设置、主题 */}
      <div className="flex items-center gap-2.5 px-2.5 py-2">
        <UserMenu />
        <Link
          href="/settings"
          aria-label="设置"
          aria-current={isActive(pathname, '/settings') ? 'page' : undefined}
          className="ml-auto flex h-7 w-7 items-center justify-center rounded-lg text-body-secondary no-underline aria-[current=page]:bg-sidebar-active aria-[current=page]:text-title aria-[current=page]:shadow-sidebar-active"
        >
          <Settings aria-hidden="true" size={16} strokeWidth={1.7} />
        </Link>
        <ThemeButton />
      </div>
    </aside>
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

  const Icon = dark ? Sun : Moon
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? '切换为亮色主题' : '切换为暗色主题'}
      className="flex h-7 w-7 items-center justify-center rounded-lg bg-transparent text-body-secondary"
    >
      <Icon aria-hidden="true" size={16} strokeWidth={1.7} />
    </button>
  )
}

/** 当前路径是否命中这个导航项。 */
function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`)
}
