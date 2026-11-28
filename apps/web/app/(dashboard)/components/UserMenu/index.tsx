'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { Bell, LogOut, Settings } from 'lucide-react'

import { useUser } from '@/lib/auth'

/**
 * 侧边栏底栏的用户菜单：头像 + 名字，悬停或聚焦弹出卡片（通知中心、个人设置、退出登录）。
 *
 * 触发器的外观照设计稿 `docs/design/handoff/components/Sidebar.dc.html` 的底栏：
 * 26px 圆形头像（没有头像图时深色底白色首字母）+ 13.5px 名字，没有按钮外框。
 * 画板没有画弹出卡片——它是为了不丢「登出」与「通知中心」两个入口
 * （已定决策 3：`/notifications` 不进侧边栏导航）。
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

/** 关闭延迟：鼠标从头像移向卡片时会短暂经过间隙，立即关会闪一下。 */
const CLOSE_DELAY_MS = 140

export function UserMenu() {
  const { user, logout } = useUser()
  const [open, setOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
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

  const name = user.display_name ?? '未命名用户'
  const avatar = safeAvatar(user.avatar_url)

  return (
    <div
      className="relative min-w-0"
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
        aria-label={`用户菜单，当前用户 ${user.display_name ?? user.email ?? '未知'}`}
        className="flex min-w-0 items-center gap-2.5 rounded-lg bg-transparent p-0 text-left text-title"
      >
        <Avatar src={avatar} initials={initialsOf(user.display_name, user.email)} size="sm" />
        <span className="truncate text-[13.5px]">{name}</span>
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute bottom-[calc(100%+8px)] left-0 z-30 w-[240px] rounded-card bg-glass p-1.5 shadow-popover"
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
            通知中心
          </Link>
          <Link href="/settings" role="menuitem" className={MENU_ITEM}>
            <Settings aria-hidden="true" size={15} strokeWidth={1.7} className="text-body-secondary" />
            个人设置
          </Link>
          <button type="button" role="menuitem" onClick={handleLogout} disabled={loggingOut} className={MENU_ITEM}>
            <LogOut aria-hidden="true" size={15} strokeWidth={1.7} className="text-caution" />
            <span className="text-caution">{loggingOut ? '正在登出…' : '退出登录'}</span>
          </button>
        </div>
      ) : null}
    </div>
  )
}

const MENU_ITEM =
  'flex w-full items-center gap-2.5 rounded-[9px] bg-transparent px-2 py-[7px] text-left text-[13.5px] text-title no-underline transition-colors hover:bg-muted disabled:opacity-60'

/** 两种尺寸：底栏 26px（画板）、卡片头部 34px。 */
const AVATAR_SIZE = { sm: 'h-[26px] w-[26px] text-[12px]', md: 'h-[34px] w-[34px] text-[14px]' } as const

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
