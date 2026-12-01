'use client'

import { useEffect, useEffectEvent, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { AnimatePresence, m } from 'motion/react'
import { Maximize2, Minimize2, X } from 'lucide-react'
import { useTranslations } from 'use-intl'

import { transition } from '@/lib/motion'

export interface SideDrawerProps {
  open: boolean
  onClose: () => void
  title: string
  /** 标题下的一行副信息（类型 / 大小等）。 */
  subtitle?: string
  /** 标题栏里关闭按钮之前的额外控件。 */
  headerExtra?: ReactNode
  children: ReactNode
}

/** 抽屉内可 Tab 到的元素。 */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * 通用右侧抽屉外壳：标题栏、关闭、加宽、Esc、焦点管理。
 *
 * 外观沿用研究页 InspectorDrawer（右侧浮层、rounded-panel、shadow-popover），
 * 但那个是常驻 DOM + `inert` 切换；这里是按需挂载 + 模态语义：
 *
 * - 打开时焦点移入抽屉，关闭时还给触发元素（WCAG 2.4.3，a11y 待办 T11）
 * - Tab 在抽屉内循环（focus trap），背景用透明遮罩接住点击并关闭
 * - 内容区自己滚动，调用方只管往 children 里放内容
 */
export function SideDrawer({ open, onClose, title, subtitle, headerExtra, children }: SideDrawerProps) {
  const t = useTranslations('argus.drawer')
  const tc = useTranslations('common')
  const [wide, setWide] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const titleId = useId()

  // 焦点：打开时记住触发元素并把焦点移入面板，关闭 / 卸载时还回去。
  // 只依赖 open——不能把 onClose 放进来，否则父组件传了不稳定的回调就会反复抢焦点。
  useEffect(() => {
    const trigger = open ? document.activeElement : null
    if (open) panelRef.current?.focus()
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus()
    }
  }, [open])

  // Esc 监听挂在 document 上（焦点落在面板外的空白处时面板自身收不到按键）；
  // onClose 经 Effect Event 读取，父组件回调不稳定也不会反复重挂监听。
  const closeOnEscape = useEffectEvent((e: globalThis.KeyboardEvent) => {
    if (e.key === 'Escape') onClose()
  })
  useEffect(() => {
    const target = open ? document : null
    target?.addEventListener('keydown', closeOnEscape)
    return () => target?.removeEventListener('keydown', closeOnEscape)
  }, [open])

  /** 把 Tab 限制在面板内：到头回绕。 */
  function trapTab(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Tab' || !panelRef.current) return
    const items = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
    const [first] = items
    const last = items.at(-1)
    if (!first || !last) {
      e.preventDefault()
      return
    }
    const active = document.activeElement
    if (e.shiftKey && (active === first || active === panelRef.current)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return (
    <AnimatePresence>
      {open ? (
        <>
          {/* 透明遮罩：点背景关闭。键盘用户用 Esc。 */}
          <div aria-hidden="true" onClick={onClose} className="fixed inset-0 z-30" />
          <m.div
            ref={panelRef}
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- 原生 <dialog open> 自带的定位 / 尺寸默认值会与 fixed 布局打架，且不提供 focus trap，这里手写
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            onKeyDown={trapTab}
            initial={{ x: 24, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 24, opacity: 0 }}
            transition={transition}
            className={`fixed top-2 right-2 bottom-2 z-40 flex max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-panel bg-panel shadow-popover transition-[width] duration-200 outline-none motion-reduce:transition-none ${
              wide ? 'w-[860px]' : 'w-[560px]'
            }`}
          >
            <div className="flex h-toolbar shrink-0 items-center gap-2 border-b border-divider pr-2.5 pl-4">
              <div className="min-w-0 flex-1">
                <h2 id={titleId} className="m-0 truncate text-[14px] font-semibold text-title">
                  {title}
                </h2>
                {subtitle ? <p className="m-0 truncate text-[12px] text-body-secondary">{subtitle}</p> : null}
              </div>
              {headerExtra}
              <button
                type="button"
                onClick={() => setWide((w) => !w)}
                aria-pressed={wide}
                aria-label={t('widen')}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-body-secondary transition-colors hover:bg-muted"
              >
                {wide ? <Minimize2 aria-hidden="true" size={14} /> : <Maximize2 aria-hidden="true" size={14} />}
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label={tc('close')}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-body-secondary transition-colors hover:bg-muted"
              >
                <X aria-hidden="true" size={15} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
          </m.div>
        </>
      ) : null}
    </AnimatePresence>
  )
}
