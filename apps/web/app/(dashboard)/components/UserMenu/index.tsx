'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { Bell, Languages, LogOut, Moon, Settings } from 'lucide-react'
import { useLocale, useTranslations } from 'use-intl'

import { FOCUS_RING, HOVER_BG } from '@/components/shell/styles'
import { useUser } from '@/lib/auth'
import { useSetLocale } from '@/lib/i18n/setLocaleContext'

/**
 * 侧边栏底栏的用户菜单：头像 + 名字，悬停或聚焦弹出卡片（通知中心、设置、深色模式、退出登录）。
 *
 * 触发器起点是设计稿 `docs/design/handoff/components/Sidebar.dc.html` 的底栏
 * （圆形头像 + 名字，无外框）；2026-11-29 按用户要求细化：头像 28px、名字下加一行邮箱、
 * 整行占满底栏剩余宽度，悬停 / 展开时有底色，键盘聚焦有描边。
 * 画板没有画弹出卡片——它是为了不丢「登出」与「通知中心」两个入口
 * （已定决策 3：`/notifications` 不进侧边栏导航）。2026-11-29 底栏去掉设置齿轮与
 * 主题月亮（用户要求），设置入口与主题切换也收进这张卡片。
 *
 * **本组件只处理已登录态。** 未登录时 `(dashboard)/layout.tsx` 的
 * AuthGuard 已经把整页 replace 到 /login，页面根本不会渲染到这里。
 *
 * 为什么不引 Radix Popover——一个悬停卡片用不着一整套无障碍原语，
 * 手写保持依赖为零。用 onPointerEnter / onPointerLeave 而非 onMouse*：
 * Pointer Events 对触屏也会触发，iPad 上轻触能打开。
 */

/** 头像取不到图片时的占位：展示昵称首字母。 */
function initialsOf(displayName: string | null, email: string | null): string {
  const source = displayName?.trim() || email?.trim() || '?'
  return [...source][0]?.toUpperCase() ?? '?'
}

/**
 * 头像地址只认 http/https。
 *
 * `avatar_url` 是用户可改的外部地址（`PATCH /api/v1/me`）。后端写入时已校验，
 * 这里渲染前再挡一次：`javascript:` 之类的协议进 `<img src>` 虽不执行，
 * 但没有理由放过去。
 */
function safeAvatar(url: string | null): string | null {
  if (!url) return null
  return /^https?:\/\//i.test(url) ? url : null
}

/** localStorage 里存主题的键。与 components/common/ThemeToggle（登录页在用）同一个。 */
const THEME_KEY = 'argus.theme'

/** 关闭延迟：鼠标从头像移向卡片时会短暂经过间隙，立即关会闪一下。 */
const CLOSE_DELAY_MS = 140

export function UserMenu() {
  const { user, logout } = useUser()
  const t = useTranslations('shell.userMenu')
  const locale = useLocale()
  const setLocale = useSetLocale()
  const [open, setOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [dark, setDark] = useState(false)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const cancelClose = () => {
    if (closeTimer.current !== null) {
      clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }

  const scheduleClose = () => {
    cancelClose()
    closeTimer.current = setTimeout(() => {
      setOpen(false)
      closeTimer.current = null
    }, CLOSE_DELAY_MS)
  }

  // 卸载时清掉挂起的定时器，避免对已卸载组件 setState。
  // 捕获的是 ref 对象本身（不是 .current），卸载那一刻读到的就是最新的定时器。
  useEffect(() => {
    const timer = closeTimer
    return () => {
      if (timer.current !== null) clearTimeout(timer.current)
    }
  }, [])

  // 主题：机制与 components/common/ThemeToggle 相同（localStorage + `<html data-theme>`）。
  // 本组件在改版页常驻（卡片收起时触发器也在），所以页面加载时由这里把存的主题写回 `<html>`。
  useEffect(() => {
    const isDark = window.localStorage.getItem(THEME_KEY) === 'dark'
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light'
    // localStorage 只在浏览器侧可读，首帧只能先按亮色渲染、挂载后再同步。
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDark(isDark)
  }, [])

  const toggleTheme = () => {
    const next = !dark
    setDark(next)
    document.documentElement.dataset.theme = next ? 'dark' : 'light'
    window.localStorage.setItem(THEME_KEY, next ? 'dark' : 'light')
  }

  const handleLogout = async () => {
    setLoggingOut(true)
    try {
      await logout()
    } finally {
      setLoggingOut(false)
    }
  }

  if (!user) {
    // 理论不可达：AuthGuard 在本组件渲染前就已经把未登录的页面跳走了。
    // 留这一行是为了类型收窄（user 在后面被当作非空用），不是为了兜底。
    return null
  }

  const name = user.display_name ?? t('unnamed')
  const avatar = safeAvatar(user.avatar_url)

  return (
    <div
      className="relative min-w-0 flex-1"
      onPointerEnter={() => {
        cancelClose()
        setOpen(true)
      }}
      onPointerLeave={scheduleClose}
      onFocus={() => setOpen(true)}
      onBlur={(e) => {
        // 焦点移到卡片内的可交互元素时不算离开
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false)
      }}
    >
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('triggerLabel', { name: user.display_name ?? user.email ?? t('unknownUser') })}
        className={`flex w-full min-w-0 items-center gap-2.5 rounded-[9px] bg-transparent px-1.5 py-1.5 text-left text-title transition-colors aria-expanded:bg-[color-mix(in_srgb,var(--text-title)_6%,transparent)] ${HOVER_BG} ${FOCUS_RING}`}
      >
        <Avatar src={avatar} initials={initialsOf(user.display_name, user.email)} size="sm" />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[13.5px] leading-[18px] font-medium">{name}</span>
          {user.email ? (
            <span className="truncate text-[12px] leading-4 text-body-tertiary">{user.email}</span>
          ) : null}
        </span>
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute inset-x-0 bottom-[calc(100%+6px)] z-30 rounded-card bg-glass p-1.5 shadow-popover"
        >
          <div className="flex items-center gap-2.5 px-2 pt-1.5 pb-2.5">
            <Avatar src={avatar} initials={initialsOf(user.display_name, user.email)} size="md" />
            <div className="min-w-0">
              <div className="truncate text-[13.5px] font-semibold text-title">{name}</div>
              {user.email ? <div className="truncate text-[12px] text-body-secondary">{user.email}</div> : null}
            </div>
          </div>
          <div className="mx-2 mb-1 border-t border-divider" />
          <Link href="/notifications" role="menuitem" className={MENU_ITEM}>
            <Bell aria-hidden="true" size={15} strokeWidth={1.7} className="text-body-secondary" />
            {t('notifications')}
          </Link>
          <Link href="/settings" role="menuitem" className={MENU_ITEM}>
            <Settings aria-hidden="true" size={15} strokeWidth={1.7} className="text-body-secondary" />
            {t('settings')}
          </Link>
          <button type="button" role="menuitemcheckbox" aria-checked={dark} onClick={toggleTheme} className={MENU_ITEM}>
            <Moon aria-hidden="true" size={15} strokeWidth={1.7} className="text-body-secondary" />
            {t('darkMode')}
            <Switch on={dark} />
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => setLocale(locale === 'en' ? 'zh-CN' : 'en')}
            className={MENU_ITEM}
          >
            <Languages aria-hidden="true" size={15} strokeWidth={1.7} className="text-body-secondary" />
            {t('language')}
          </button>
          <div className="mx-2 my-1 border-t border-divider" />
          <button type="button" role="menuitem" onClick={handleLogout} disabled={loggingOut} className={MENU_ITEM}>
            <LogOut aria-hidden="true" size={15} strokeWidth={1.7} className="text-caution" />
            <span className="text-caution">{loggingOut ? t('loggingOut') : t('logout')}</span>
          </button>
        </div>
      ) : null}
    </div>
  )
}

const MENU_ITEM =
  'flex w-full items-center gap-2.5 rounded-[9px] bg-transparent px-2 py-[7px] text-left text-[13.5px] text-title no-underline outline-none transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-evidence/60 disabled:opacity-60'

/** 两种尺寸：底栏 28px（画板 26px，配两行文字放大一档）、卡片头部 34px。 */
const AVATAR_SIZE = { sm: 'h-7 w-7 text-[12px]', md: 'h-[34px] w-[34px] text-[14px]' } as const

/** 开关外观（纯展示，状态由外层 `menuitemcheckbox` 的 `aria-checked` 表达）。 */
function Switch({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`ml-auto flex h-4 w-7 shrink-0 items-center rounded-pill p-0.5 transition-colors ${on ? 'bg-evidence' : 'bg-progress-pending'}`}
    >
      <span
        className={`h-3 w-3 rounded-full bg-surface shadow-[0_1px_2px_var(--ring)] transition-transform duration-200 motion-reduce:transition-none ${on ? 'translate-x-3' : ''}`}
      />
    </span>
  )
}

function Avatar({ src, initials, size }: { src: string | null; initials: string; size: keyof typeof AVATAR_SIZE }) {
  const box = `${AVATAR_SIZE[size]} shrink-0 overflow-hidden rounded-full`
  if (src) {
    // 头像来自外部地址（GitHub 等），不走 next/image 的优化。
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" aria-hidden="true" className={`${box} object-cover`} />
  }
  return (
    <span
      aria-hidden="true"
      className={`${box} flex items-center justify-center bg-sidebar-avatar font-semibold text-white`}
    >
      {initials}
    </span>
  )
}
