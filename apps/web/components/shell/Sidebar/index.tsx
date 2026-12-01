'use client'

import { CircleUserRound, History } from 'lucide-react'
import { m, useReducedMotion } from 'motion/react'
import type { Route } from 'next'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { FocusEvent, KeyboardEvent, MouseEvent, PointerEvent, ReactNode } from 'react'

import { UserMenu } from '@/app/(dashboard)/components/UserMenu'
import { DURATION, EASE } from '@/lib/motion'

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
 * 悬停动效：导航图标悬停时轻弹一下（回弹缓动，减少动态效果时不动）；
 * 「新研究」按钮悬停时轻微抬起 + 投影加深。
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

/**
 * 收起状态：记在 localStorage（纯界面偏好），做法与 `RecentList` 的分组收起一致
 * （`useSyncExternalStore` + 同页自定义事件，`storage` 事件只在别的标签页触发）。
 */
const COLLAPSED_KEY = 'argus.sidebar.collapsed'
const COLLAPSED_EVENT = 'argus:sidebar-collapsed'

function readCollapsed(): boolean {
  return window.localStorage.getItem(COLLAPSED_KEY) === '1'
}

function subscribeCollapsed(onChange: () => void): () => void {
  window.addEventListener('storage', onChange)
  window.addEventListener(COLLAPSED_EVENT, onChange)
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener(COLLAPSED_EVENT, onChange)
  }
}

/**
 * 宽度动画的两端（px）。Motion 不接受 CSS 变量，数字要与样式保持一致：
 * 展开 = `--spacing-sidebar`（`w-sidebar`，228）；窄栏 = 36px 图标按钮 + 左右各 10px 内边距（`w-[56px]`）。
 */
const FULL_WIDTH = 228
const RAIL_WIDTH = 56

/** 窄栏图标的 flyout：鼠标离开图标与 flyout 后延迟关闭的毫秒数，避免划过时闪烁。 */
const FLYOUT_CLOSE_DELAY = 150
/** flyout 左缘离图标右缘的距离（图标右缘到窄栏边缘 10px，再留 2px 间隙）。 */
const FLYOUT_OFFSET = 12
/** 入场滑动的起点：flyout 从左边滑出来，距离要够大才看得出是「滑」而不是「淡入」。 */
const FLYOUT_SLIDE = 14
/** 事件委托用的选择器：窄栏图标（`data-flyout-trigger`）与 flyout 盒子（`data-rail-flyout`）。 */
const TRIGGER_SELECTOR = '[data-flyout-trigger]'
const FLYOUT_SELECTOR = '[data-rail-flyout]'
/**
 * flyout 盒子：固定定位（窄栏外层 `overflow-hidden` 会裁掉绝对定位的子元素），坐标由图标的位置算出。
 * 圆角用 `rounded-row`（10px）而不是面板的 16px——它是贴着图标的小菜单，不是浮层面板。
 *
 * 内边距 2px + 单行菜单项 32px = **总高 36px**，与窄栏图标 hover 的高亮背景同高，
 * 菜单贴着图标看是一块，不是浮在下面的一块。
 */
const FLYOUT_BOX = 'fixed z-50 rounded-row bg-window shadow-popover'
/** flyout 里的单行链接（导航项名称）。 */
const FLYOUT_ITEM = `flex h-8 items-center gap-3 rounded-[7px] px-3 text-[14px] leading-5 whitespace-nowrap text-title no-underline ${HOVER_BG} ${FOCUS_RING}`

/** 窄栏里的 36px 图标按钮 / 链接（选中态与展开态导航共用 `ROW_ACTIVE`）。 */
const RAIL_BUTTON = `flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] bg-transparent no-underline transition-colors duration-150 ${HOVER_BG} ${FOCUS_RING}`

/** 图标悬停轻弹：回弹缓动（与追问框、模板卡同一手感），减少动态效果时不动。 */
const ICON_POP =
  'transition-transform duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] motion-reduce:transition-none'

/**
 * 「新研究」按钮悬停：在原有投影（发丝圈 + 内高光 + 1px 浅影）后面叠一层 `--shadow-stack-hover`
 * （0 4px 14px，亮色浅灰 / 暗色纯黑，globals.css 已按主题给了两套），再上移 1px。
 * 用任意属性而不是 `hover:shadow-*`：后者会整个替换掉原投影。
 * 减少动态效果时不位移、不过渡；按下回到原位。
 */
const NEW_HOVER =
  'transition-[translate,scale,box-shadow] duration-150 hover:-translate-y-px hover:[box-shadow:var(--sidebar-new-shadow),var(--shadow-stack-hover)] active:translate-y-0 active:scale-[0.985] motion-reduce:transition-none motion-reduce:hover:translate-y-0'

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
  // localStorage 是外部状态：服务端快照按「展开」，浏览器侧读真值。
  // 外壳在登录守卫之后才渲染（只在客户端），首帧就是真值，`initial={false}` 保证进页不播动画。
  const collapsed = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false)
  const reduceMotion = useReducedMotion()
  /** 切换后点的那个按钮会卸载；记一下，让对面新出现的按钮接住焦点（键盘用户不丢位置）。 */
  const refocus = useRef(false)

  const setCollapsed = (next: boolean) => {
    refocus.current = true
    window.localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0')
    window.dispatchEvent(new Event(COLLAPSED_EVENT))
  }
  const takeFocus = (el: HTMLButtonElement | null) => {
    if (el && refocus.current) {
      refocus.current = false
      el.focus()
    }
  }

  // `m.div` 负责宽度动画并裁掉溢出：aside 宽度是固定的（展开 228 / 窄栏 56），
  // 动画中不会重排文字，只是被逐渐露出 / 裁掉。主内容面板是 `flex-1`，自动跟着让出 / 占满。
  // 窄栏图标的 flyout 用固定定位，不受这层裁切影响。
  return (
    <div className="flex h-full min-h-[600px] shrink-0">
      <m.div
        initial={false}
        // oxlint-disable-next-line react-doctor/no-layout-property-animation -- 用户要求用 Motion 做宽度过渡；只动这一个侧栏容器，内容宽度固定不重排
        animate={{ width: collapsed ? RAIL_WIDTH : FULL_WIDTH }}
        transition={reduceMotion ? { duration: 0 } : { duration: DURATION.fold, ease: EASE }}
        className="flex h-full min-h-[600px] shrink-0 overflow-hidden"
      >
        {collapsed ? (
          <SidebarRail
            pathname={pathname}
            onExpand={() => setCollapsed(false)}
            expandRef={takeFocus}
            recentThreads={recentThreads}
            onDeleteReports={onDeleteReports}
            onTogglePin={onTogglePin}
            onRenameReport={onRenameReport}
          />
        ) : (
          <SidebarPanel
            pathname={pathname}
            recentThreads={recentThreads}
            onDeleteReports={onDeleteReports}
            onTogglePin={onTogglePin}
            onRenameReport={onRenameReport}
            onToggle={() => setCollapsed(true)}
            toggleRef={takeFocus}
          />
        )}
      </m.div>
    </div>
  )
}

interface SidebarPanelProps extends SidebarProps {
  pathname: string
  onToggle: () => void
  toggleRef?: (el: HTMLButtonElement | null) => void
}

/** 完整侧边栏（228px），展开态用。 */
function SidebarPanel({
  pathname,
  recentThreads = EMPTY_RECENT,
  onDeleteReports,
  onTogglePin,
  onRenameReport,
  onToggle,
  toggleRef,
}: SidebarPanelProps) {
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
          ref={toggleRef}
          type="button"
          onClick={onToggle}
          aria-label="收起侧边栏"
          className={`flex h-7 w-7 items-center justify-center rounded-lg bg-transparent text-body-secondary transition-colors hover:text-title ${HOVER_BG} ${FOCUS_RING}`}
        >
          <PanelIcon />
        </button>
      </div>

      {/* 新研究 */}
      <Link
        href="/explore"
        className={`group/new mb-3 flex items-center gap-[9px] rounded-[11px] bg-sidebar-new px-[11px] py-2 text-[14px] leading-5 font-medium text-title no-underline shadow-sidebar-new ${NEW_HOVER} ${FOCUS_RING}`}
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

/** 窄栏当前打开的 flyout：哪个图标的、锚点坐标（视口坐标）、是否从另一个 flyout 直接切换过来。 */
interface Flyout {
  id: string
  left: number
  /** `anchor` 为 top 时是 flyout 顶边离视口顶部的距离；为 bottom 时是底边离视口底部的距离。 */
  y: number
  anchor: 'top' | 'bottom'
  /** 从另一个图标的 flyout 切过来：不再播入场动画，避免闪。 */
  instant: boolean
}

/**
 * 焦点保护：焦点在窄栏内的输入框（改名），或在 body 上的 dialog（会话菜单）里时，
 * 鼠标移开不关 flyout——否则正在编辑的内容会随卸载丢掉。
 */
function holdsFocusUi(root: HTMLElement | null, active: Element | null): boolean {
  if (!active) return false
  if (active.closest('dialog, [role="dialog"]')) return true
  return Boolean(root?.contains(active)) && active.matches('input, textarea')
}

/**
 * 收起态的窄图标栏：「展开」、「新研究」、四个导航图标、「最近研究」，底部是账户。
 *
 * 悬停（或键盘聚焦）某个图标，在它右侧弹出**该图标自己的** flyout：导航项显示名称，
 * 最近研究显示会话列表（复用 `RecentList`），账户显示账户菜单（复用 `UserMenu`）。
 * 点图标本身仍直接导航。图标的可访问名由 `aria-label` 提供（不再用 `title`，免得和 flyout 重复提示）。
 *
 * 开合：移到图标上打开；移到 flyout 上保持；离开图标与 flyout 150ms 后关；
 * 从一个图标移到另一个直接切换。键盘：图标聚焦打开，Esc 关闭并把焦点留在图标上，
 * flyout 紧跟在图标后面，Tab 可进入；焦点移出窄栏时关闭。
 */
function SidebarRail({
  pathname,
  onExpand,
  expandRef,
  recentThreads,
  onDeleteReports,
  onTogglePin,
  onRenameReport,
}: SidebarProps & {
  pathname: string
  onExpand: () => void
  expandRef: (el: HTMLButtonElement | null) => void
}) {
  const [flyout, setFlyout] = useState<Flyout | null>(null)
  const closeTimer = useRef<number | undefined>(undefined)
  const asideRef = useRef<HTMLElement | null>(null)
  /** 打开当前 flyout 的图标：Esc 时把焦点还给它。 */
  const trigger = useRef<HTMLElement | null>(null)
  /** Esc 后我们把焦点还给图标，那一下 focus 事件不该再把 flyout 打开。 */
  const skipFocusOpen = useRef(false)

  // 卸载时清掉挂起的定时器；捕获 ref 对象本身，卸载那一刻读到的就是最新的定时器。
  useEffect(() => {
    const timer = closeTimer
    return () => window.clearTimeout(timer.current)
  }, [])

  // flyout 的位置只在打开那一刻量一次：窗口缩放或页面滚动时直接关掉，比重算简单。
  // 滚动用捕获阶段监听（scroll 不冒泡）；flyout 里列表自己的滚动不算。
  // 没开的时候 `setFlyout(null)` 是同值更新，React 会直接跳过，所以监听常驻。
  useEffect(() => {
    const onResize = () => setFlyout(null)
    const onScroll = (e: Event) => {
      if (e.target instanceof Element && e.target.closest(FLYOUT_SELECTOR)) return
      setFlyout(null)
    }
    // oxlint-disable-next-line github/prefer-observers -- 要的是窗口尺寸变化的通知，ResizeObserver 观察的是元素
    window.addEventListener('resize', onResize)
    // oxlint-disable-next-line github/prefer-observers -- 任何滚动容器滚动都要关（捕获阶段），IntersectionObserver 表达不了
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [])

  const cancelClose = () => window.clearTimeout(closeTimer.current)
  const closeNow = () => {
    cancelClose()
    setFlyout(null)
  }
  const scheduleClose = () => {
    cancelClose()
    closeTimer.current = window.setTimeout(() => {
      if (holdsFocusUi(asideRef.current, document.activeElement)) return
      setFlyout(null)
    }, FLYOUT_CLOSE_DELAY)
  }
  const openFor = (id: string, el: HTMLElement, anchor: 'top' | 'bottom') => {
    cancelClose()
    trigger.current = el
    const rect = el.getBoundingClientRect()
    const left = rect.right + FLYOUT_OFFSET
    // 竖直方向与图标**中心对齐**：菜单通常比图标高，顶边对齐会让它看着偏低。
    // 高度要等渲染出来才知道，所以这里按一个估算值算，渲染后再校正。
    const y = anchor === 'top' ? rect.top + rect.height / 2 : window.innerHeight - rect.bottom - rect.height / 2
    setFlyout((prev) => ({ id, left, y, anchor, instant: prev !== null }))
  }

  // 以下事件全部委托在 aside 上：图标带 `data-flyout-trigger`（id）与可选的 `data-flyout-anchor`，
  // flyout 盒子带 `data-rail-flyout`。事件处理函数里才读 ref / DOM，渲染期不碰。
  const onPointerOver = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch' || !(e.target instanceof Element)) return
    const el = e.target.closest<HTMLElement>(TRIGGER_SELECTOR)
    if (el) {
      openFor(el.dataset.flyoutTrigger ?? '', el, el.dataset.flyoutAnchor === 'bottom' ? 'bottom' : 'top')
    } else if (e.target.closest(FLYOUT_SELECTOR)) {
      cancelClose()
    } else {
      // 窄栏的空白处：不属于任何图标，也不在 flyout 上。
      scheduleClose()
    }
  }
  const onFocus = (e: FocusEvent<HTMLElement>) => {
    if (skipFocusOpen.current) {
      skipFocusOpen.current = false
      return
    }
    if (!(e.target instanceof Element)) return
    const el = e.target.closest<HTMLElement>(TRIGGER_SELECTOR)
    // 只有键盘聚焦才打开；鼠标点击也会聚焦，那时打开会让 flyout 在鼠标走后还赖着。
    if (el?.matches(':focus-visible')) {
      openFor(el.dataset.flyoutTrigger ?? '', el, el.dataset.flyoutAnchor === 'bottom' ? 'bottom' : 'top')
    }
  }
  const onClick = (e: MouseEvent<HTMLElement>) => {
    if (!(e.target instanceof Element)) return
    const el = e.target.closest<HTMLElement>(TRIGGER_SELECTOR)
    if (el) {
      // 账户图标点一下打开（触屏没有悬停）；其余图标点击是导航，立即收起。
      if (el.dataset.flyoutTrigger === 'account') openFor('account', el, 'bottom')
      else closeNow()
    } else if (e.target.closest(`${FLYOUT_SELECTOR} a[href]`)) {
      // 点 flyout 里的链接（导航项、最近研究条目、账户菜单里的链接）后收回。
      closeNow()
    }
  }
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    // 子组件（改名框、会话菜单）已经处理过的 Esc、以及来自 body 上 portal 的 Esc 都不归这里管。
    if (e.key !== 'Escape' || e.defaultPrevented || !flyout || !e.currentTarget.contains(e.target as Node)) return
    const el = trigger.current
    if (el && document.activeElement?.closest(FLYOUT_SELECTOR)) {
      // flyout 即将卸载，把焦点还给图标，键盘用户不丢位置。
      skipFocusOpen.current = true
      el.focus()
    }
    closeNow()
  }
  const onBlur = (e: FocusEvent<HTMLElement>) => {
    // 焦点移出窄栏就关；移进 body 上的 dialog（会话菜单）不算移出，relatedTarget 为空（点到空白处）也不处理。
    const next = e.relatedTarget
    if (next instanceof Element && !e.currentTarget.contains(next) && !next.closest('dialog, [role="dialog"]')) {
      closeNow()
    }
  }

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-static-element-interactions -- 悬停 / 聚焦 / 点击 / Esc 的事件委托，真正可操作的是里面的链接与按钮
    <aside
      ref={asideRef}
      aria-label="主导航"
      onPointerOver={onPointerOver}
      onPointerLeave={scheduleClose}
      onFocus={onFocus}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
      className="flex h-full min-h-[600px] w-[56px] shrink-0 flex-col items-center gap-1 bg-window px-2.5 pt-4 pb-3 text-title"
    >
      {/* oxlint-disable-next-line github/a11y-no-title-attribute -- 窄栏图标的悬停提示（用户要求）；可访问名由 aria-label 提供 */}
      <button
        ref={expandRef}
        type="button"
        onClick={onExpand}
        aria-label="展开侧边栏"
        aria-expanded={false}
        title="展开侧边栏"
        className={`${RAIL_BUTTON} mb-3 text-body-secondary hover:text-title`}
      >
        <PanelIcon />
      </button>

      <Link
        href="/explore"
        aria-label="新研究"
        data-flyout-trigger="new"
        className={`${RAIL_BUTTON} mb-2 bg-sidebar-new text-title shadow-sidebar-new`}
      >
        <Icon size={16} strokeWidth={2}>
          <path d="M12 5v14M5 12h14" />
        </Icon>
      </Link>
      {flyout?.id === 'new' ? (
        <FlyoutBox flyout={flyout}>
          <Link href="/explore" className={FLYOUT_ITEM}>
            新研究
            <span className="ml-auto flex gap-[3px]">
              <Kbd>⌘</Kbd>
              <Kbd>K</Kbd>
            </span>
          </Link>
        </FlyoutBox>
      ) : null}

      <nav className="flex flex-col gap-1">
        {NAV_ITEMS.map((item) => (
          <Fragment key={item.href}>
            <Link
              href={item.href}
              aria-label={item.label}
              aria-current={isActive(pathname, item.href) ? 'page' : undefined}
              data-flyout-trigger={item.href}
              className={`${RAIL_BUTTON} text-body-secondary hover:text-title ${ROW_ACTIVE}`}
            >
              <Icon size={17} strokeWidth={1.7}>
                {item.icon}
              </Icon>
            </Link>
            {flyout?.id === item.href ? (
              <FlyoutBox flyout={flyout}>
                <Link href={item.href} className={FLYOUT_ITEM}>
                  {item.label}
                </Link>
              </FlyoutBox>
            ) : null}
          </Fragment>
        ))}

        {/* 最近研究：图标进研究记录页（与展开态「查找」同一去处），flyout 是最近研究列表 */}
        <Link
          href="/reports"
          aria-label="最近研究"
          aria-current={isActive(pathname, '/reports') ? 'page' : undefined}
          data-flyout-trigger="recent"
          className={`${RAIL_BUTTON} text-body-secondary hover:text-title ${ROW_ACTIVE}`}
        >
          <History size={17} strokeWidth={1.7} aria-hidden="true" />
        </Link>
        {flyout?.id === 'recent' ? (
          <FlyoutBox flyout={flyout} className="flex max-h-[min(70vh,520px)] w-sidebar flex-col p-2.5">
            {recentThreads?.length ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <RecentList
                  alwaysOpen
                  threads={recentThreads}
                  pathname={pathname}
                  onDeleteReports={onDeleteReports}
                  onTogglePin={onTogglePin}
                  onRenameReport={onRenameReport}
                />
              </div>
            ) : (
              <p className="m-0 px-3 py-2 text-[13.5px] text-body-tertiary">还没有研究记录</p>
            )}
          </FlyoutBox>
        ) : null}
      </nav>

      {/* 账户：flyout 里是底栏同一个账户菜单组件，贴着图标底边向上长 */}
      <button
        type="button"
        aria-label="账户"
        aria-haspopup="true"
        aria-expanded={flyout?.id === 'account'}
        data-flyout-trigger="account"
        data-flyout-anchor="bottom"
        className={`${RAIL_BUTTON} mt-auto text-body-secondary hover:text-title`}
      >
        <CircleUserRound size={17} strokeWidth={1.7} aria-hidden="true" />
      </button>
      {flyout?.id === 'account' ? (
        <FlyoutBox flyout={flyout} className="flex w-[216px] p-1.5">
          <UserMenu />
        </FlyoutBox>
      ) : null}
    </aside>
  )
}

/**
 * 窄栏图标的 flyout 盒子：固定定位在图标右侧，**竖直方向与图标中心对齐**，
 * 从左向右滑入并淡入（减少动态效果时不动）。
 *
 * 竖直对齐靠 CSS 自己做：菜单渲染后才知道自己多高，用 `top` 定位再补偏移就得量两次。
 * 这里把图标中心那一行作为锚点——菜单用 `translateY(-50%)` 相对自己的中心，
 * 外层再给一个 `top` 就是图标中心，于是两者中心重合。
 *
 * 在 DOM 里紧跟着它的图标，键盘 Tab 走完图标自然进入。
 */
function FlyoutBox({
  flyout,
  className = 'p-0.5',
  children,
}: {
  flyout: Flyout
  className?: string
  children: ReactNode
}) {
  const reduceMotion = useReducedMotion()
  // 锚点=top：菜单中心对齐图标中心；锚点=bottom：菜单底边对齐图标底边（账户菜单向上长）。
  const position =
    flyout.anchor === 'top'
      ? { top: flyout.y, left: flyout.left, y: '-50%' }
      : { bottom: flyout.y, left: flyout.left, y: '0%' }
  return (
    <m.div
      data-rail-flyout=""
      initial={flyout.instant || reduceMotion ? false : { opacity: 0, x: -FLYOUT_SLIDE }}
      animate={{ opacity: 1, x: 0 }}
      transition={reduceMotion ? { duration: 0 } : { duration: DURATION.fold, ease: EASE }}
      style={position}
      className={`${FLYOUT_BOX} ${className}`}
    >
      {children}
    </m.div>
  )
}

/** 侧栏开合图标（画板的收起图标）：展开态与窄栏态共用。 */
function PanelIcon() {
  return (
    <Icon size={17} strokeWidth={1.7}>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M9 4v16" />
    </Icon>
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
