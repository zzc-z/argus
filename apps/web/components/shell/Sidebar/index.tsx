'use client'

import type { Route } from 'next'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { IconSpan } from '@/components/common/IconSpan'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { UserMenu } from '@/app/(dashboard)/components/UserMenu'

import type { RecentResearch } from '../types'

/**
 * 新外壳的侧边栏。
 *
 * 视觉规格来自设计稿 `docs/design/handoff/components/Sidebar.dc.html`：
 * 228px 宽、贴窗口边缘不浮动、顶部红黄绿窗口按钮、logo、新研究按钮
 * （带 ⌘K）、三个导航项、最近研究列表、底部头像与主题切换。
 *
 * 配色全部走设计 token（globals.css 的设计变量段）。
 */
export interface SidebarProps {
  /** 最近研究列表（由 AppShell 传入，页面负责取数）。 */
  recentResearch?: RecentResearch[]
}

const EMPTY_RECENT: RecentResearch[] = []

const NAV_ITEMS = [
  { href: '/reports', icon: 'article', label: '报告' },
  { href: '/library', icon: 'dataset', label: '资料库' },
  { href: '/topics', icon: 'dynamic_feed', label: '主题订阅' },
] as const

export function Sidebar({ recentResearch = EMPTY_RECENT }: SidebarProps) {
  const pathname = usePathname()

  return (
    <aside
      aria-label="主导航"
      className="flex h-full w-sidebar shrink-0 flex-col bg-window pb-3 pl-2.5 pr-2.5 pt-4"
    >
      {/* 窗口按钮 + 收起侧边栏 */}
      <div className="flex items-center gap-2 px-2 pb-[18px]">
        <WindowDot color="#ff5f57" />
        <WindowDot color="#febc2e" />
        <WindowDot color="#28c840" />
        <span className="flex-1" />
        <button
          type="button"
          aria-label="收起侧边栏"
          className="flex h-7 w-7 items-center justify-center rounded-lg bg-transparent text-body-secondary transition-colors hover:bg-muted"
        >
          <IconSpan name="menu" size={16} />
        </button>
      </div>

      {/* logo */}
      <div className="flex items-center gap-2.5 px-2 pb-3.5">
        <span className="flex h-[22px] w-[22px] items-center justify-center rounded-md bg-btn-primary">
          <span className="h-1.5 w-1.5 rounded-full bg-btn-primary-text" />
        </span>
        <span className="text-[15px] font-semibold tracking-tight text-title">Argus</span>
      </div>

      {/* 新研究 */}
      <Link
        href="/explore"
        className="mb-3 flex items-center gap-2.5 rounded-[11px] bg-glass px-[11px] py-2 text-[13.5px] text-title shadow-[0_0_0_0.5px_rgb(0_0_0/0.14),inset_0_1px_0_#fff,inset_0_-1px_0_rgb(0_0_0/0.04),0_1px_3px_rgb(20_22_26/0.08)]"
      >
        <IconSpan name="add" size={16} className="text-body-secondary" />
        新研究
        <span className="ml-auto flex gap-[3px]">
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </span>
      </Link>

      {/* 导航 */}
      <nav className="flex flex-col gap-0.5">
        {NAV_ITEMS.map((item) => (
          <SidebarLink
            key={item.href}
            href={item.href}
            icon={item.icon}
            label={item.label}
            active={isActive(pathname, item.href)}
          />
        ))}
      </nav>

      {/* 最近研究 */}
      {recentResearch.length > 0 ? (
        <>
          <div className="px-[11px] pb-1.5 pt-[18px] text-[12px] font-semibold text-body-secondary">
            最近研究
          </div>
          <div className="flex flex-col gap-0.5">
            {recentResearch.map((item) => (
              <Link
                key={item.href}
                href={item.href as Route}
                aria-current={isActive(pathname, item.href) ? 'page' : undefined}
                className="flex items-center gap-2 rounded-[9px] px-[11px] py-[7px] text-[13.5px] text-body transition-colors hover:bg-muted"
              >
                {item.running ? (
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-evidence" />
                ) : null}
                <span className="truncate">{item.title}</span>
              </Link>
            ))}
          </div>
        </>
      ) : null}

      <div className="flex-1" />

      {/* 底部：用户菜单（含登出）+ 通知 + 设置 + 主题 */}
      <div className="flex items-center gap-2.5 px-2.5 py-2">
        {/*
          用户菜单复用旧外壳的 UserMenu——它带**登出**功能，新设计稿的
          侧边栏没画这个入口，但功能不能丢。它的样式在自己的 CSS Module 里
          （仍是 Material token），新外壳里其余部分走设计 token。
        */}
        <UserMenu />
        <Link
          href="/notifications"
          aria-label="通知中心"
          aria-current={isActive(pathname, '/notifications') ? 'page' : undefined}
          className="ml-auto flex h-7 w-7 items-center justify-center rounded-lg text-body-secondary transition-colors hover:bg-muted"
        >
          <IconSpan name="notifications" size={16} />
        </Link>
        <Link
          href="/settings"
          aria-label="设置"
          aria-current={isActive(pathname, '/settings') ? 'page' : undefined}
          className="flex h-7 w-7 items-center justify-center rounded-lg text-body-secondary transition-colors hover:bg-muted"
        >
          <IconSpan name="settings" size={16} />
        </Link>
        <ThemeToggle />
      </div>
    </aside>
  )
}

function WindowDot({ color }: { color: string }) {
  return (
    <span
      aria-hidden="true"
      className="h-3 w-3 rounded-full shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.18)]"
      style={{ background: color }}
    />
  )
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded-[5px] bg-black/[0.06] px-[5px] text-[11px] leading-[18px] text-body-secondary">
      {children}
    </kbd>
  )
}

function SidebarLink({
  href,
  icon,
  label,
  active,
}: {
  href: string
  icon: string
  label: string
  active: boolean
}) {
  return (
    <Link
      href={href as Route}
      aria-current={active ? 'page' : undefined}
      className="flex items-center gap-2.5 rounded-[9px] px-[11px] py-[7px] text-[13.5px] text-body transition-colors hover:bg-muted aria-[current=page]:bg-sidebar-active aria-[current=page]:text-title aria-[current=page]:shadow-[inset_0_1px_0_rgb(255_255_255/0.9),0_0_0_0.5px_rgb(0_0_0/0.08)]"
    >
      <IconSpan name={icon} size={18} className="text-body-secondary" />
      {label}
    </Link>
  )
}

/** 当前路径是否命中这个导航项。 */
function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`)
}
