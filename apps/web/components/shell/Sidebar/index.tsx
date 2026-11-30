'use client'

import type { Route } from 'next'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

import { UserMenu } from '@/app/(dashboard)/components/UserMenu'

import { DatabasePaths } from '../icons'
import { RecentList } from '../RecentList'
import { FOCUS_RING, HOVER_BG } from '../styles'
import type { DeleteReports, RecentThread, RenameReport, TogglePin } from '../types'

/**
 * 新外壳的侧边栏。
 *
 * 逐项照设计稿 `docs/design/handoff/components/Sidebar.dc.html`（暗色对照
 * `dark/SidebarDark.dc.html`）：228px 宽、贴窗口边缘不浮动；从上到下是
 * logo + 收起、「新研究 ⌘K」、导航项、最近研究（`RecentList`）、底栏账户。
 *
 * 与画板不同的几处（用户 2026-11-29 定）：
 * - 去掉左上角 mac 式的红黄绿窗口按钮——这是网页应用，那三个点不能点，logo 上移到那一行
 * - 导航去掉「研究记录」：最近研究右侧的「查找」就进那一页，不重复放入口
 * - 导航是研究空间、知识图谱、资料库、概览四项（新模块设计稿
 *   `docs/design/proposals/new-modules.html`；资料库之外三项的图标取自该稿）
 * - 底栏去掉分割线、设置齿轮、主题月亮：设置与主题切换都收进账户菜单（`UserMenu`），
 *   底栏只剩账户一行
 *
 * 悬停动效：导航图标悬停时轻弹一下（回弹缓动，减少动态效果时不动）。
 *
 * 画板里不在 tokens.css 的几个取值（新研究按钮的 72% 底、最近研究的
 * 文字色、头像底色等）补在 globals.css 的「侧边栏专用」变量里，亮暗两套。
 *
 * 图标：照搬画板的内联 SVG path（lucide 里没有完全同形的，如资料库多一道环），
 * 尺寸与线宽也照画板。
 */
export interface SidebarProps {
  /** 最近研究会话（由 AppShell 传入，`NewShell` 负责取数）。 */
  recentThreads?: RecentThread[]
  /** 删除会话。 */
  onDeleteReports?: DeleteReports
  /** 置顶 / 取消置顶会话。 */
  onTogglePin?: TogglePin
  /** 改会话标题。 */
  onRenameReport?: RenameReport
}

const EMPTY_RECENT: RecentThread[] = []

/** 图标悬停轻弹：回弹缓动（与追问框、模板卡同一手感），减少动态效果时不动。 */
const ICON_POP =
  'transition-transform duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] motion-reduce:transition-none'

const NAV_ITEMS: ReadonlyArray<{ href: Route; icon: ReactNode; label: string }> = [
  {
    href: '/spaces',
    label: '研究空间',
    icon: (
      <>
        <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
        <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
        <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
        <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
      </>
    ),
  },
  {
    href: '/graph',
    label: '知识图谱',
    icon: (
      <>
        <circle cx="6" cy="7" r="2.5" />
        <circle cx="18" cy="6" r="2.5" />
        <circle cx="12" cy="17" r="2.5" />
        <path d="M8.3 8.2 10.8 15M16.6 8.1l-3.4 6.8M8.5 7l7-.8" />
      </>
    ),
  },
  {
    href: '/library',
    label: '资料库',
    icon: <DatabasePaths />,
  },
  {
    href: '/overview',
    label: '概览',
    icon: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  },
]

/**
 * 导航项的底样式（画板 `off`）：14px 常规字重，未选中用正文色，
 * 悬停 / 选中加深到标题色——比画板的 13.5px 全标题色多一档层次。
 */
const ROW = `flex items-center rounded-[9px] px-[11px] py-2 text-[14px] leading-5 text-body no-underline transition-colors duration-150 hover:text-title ${HOVER_BG} ${FOCUS_RING}`

/** 选中态（画板 `on`）：半透明白底 + 顶部高光 + 发丝外圈 + 字重 500。 */
const ROW_ACTIVE =
  'aria-[current=page]:bg-sidebar-active aria-[current=page]:font-medium aria-[current=page]:text-title aria-[current=page]:shadow-sidebar-active'

export function Sidebar({
  recentThreads = EMPTY_RECENT,
  onDeleteReports,
  onTogglePin,
  onRenameReport,
}: SidebarProps) {
  const pathname = usePathname()

  return (
    <aside
      aria-label="主导航"
      className="flex h-full min-h-[600px] w-sidebar shrink-0 flex-col bg-window px-2.5 pt-4 pb-3 text-title"
    >
      {/* logo + 收起侧边栏（原画板这一行是 mac 窗口按钮，已去掉） */}
      <div className="flex items-center gap-[9px] px-2 pt-0.5 pb-4">
        <span className="flex h-[22px] w-[22px] items-center justify-center rounded-md bg-btn-primary">
          <span className="h-1.5 w-1.5 rounded-full bg-sidebar-logo-dot" />
        </span>
        <span className="text-[15px] font-semibold tracking-[-0.01em]">Argus</span>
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

      {/* 新研究 */}
      <Link
        href="/explore"
        className={`group/new mb-3 flex items-center gap-[9px] rounded-[11px] bg-sidebar-new px-[11px] py-2 text-[14px] leading-5 font-medium text-title no-underline shadow-sidebar-new transition-transform duration-150 active:scale-[0.985] motion-reduce:transition-none ${FOCUS_RING}`}
      >
        <Icon
          size={16}
          strokeWidth={2}
          className={`text-body-secondary ${ICON_POP} group-hover/new:rotate-90 group-hover/new:text-title`}
        >
          <path d="M12 5v14M5 12h14" />
        </Icon>
        新研究
        <span className="ml-auto flex gap-[3px]">
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </span>
      </Link>

      {/* 导航：画板里各项紧挨着；留 4px，相邻两项的悬停 / 选中底不粘在一起 */}
      <nav className="flex flex-col gap-1">
        {NAV_ITEMS.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive(pathname, item.href) ? 'page' : undefined}
            className={`group/nav ${ROW} gap-2.5 ${ROW_ACTIVE}`}
          >
            <Icon
              size={17}
              strokeWidth={1.7}
              className={`text-body-secondary transition-[color,transform] group-hover/nav:text-title group-aria-[current=page]/nav:text-title ${ICON_POP} group-hover/nav:-translate-y-px group-hover/nav:scale-110`}
            >
              {item.icon}
            </Icon>
            {item.label}
          </Link>
        ))}
      </nav>

      {/* 最近研究：占满导航与底栏之间的空间，条目多了在这一块里自己滚 */}
      <div className="flex min-h-0 flex-1 flex-col">
        <RecentList
          threads={recentThreads}
          pathname={pathname}
          onDeleteReports={onDeleteReports}
          onTogglePin={onTogglePin}
          onRenameReport={onRenameReport}
        />
      </div>

      {/* 底栏：只有账户一行（点开是账户菜单：通知、设置、主题、登出） */}
      <div className="mt-2 flex">
        <UserMenu />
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

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-[5px] bg-sidebar-kbd px-[5px] font-[inherit] text-[11px] leading-[18px] text-body-secondary">
      {children}
    </kbd>
  )
}

/** 当前路径是否命中这个导航项。 */
function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`)
}
