'use client'

import { MoreHorizontal, PenLine, Pin, PinOff, Trash2 } from 'lucide-react'
import { AnimatePresence, m } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'use-intl'

import { EASE, popoverVariants } from '@/lib/motion'

/**
 * 研究会话的「⋯」操作菜单（侧边栏与研究记录页共用）。
 *
 * - 置顶：只在传了 `onTogglePin` 时出现（目前只有侧边栏，置顶记在后端的
 *   `pinned_at` 上，见 `lib/api/reports.ts`）
 * - 重命名：只在传了 `onRename` 时出现。**输入框不在菜单面板里**——面板挂
 *   在 `document.body` 上，`useDismiss` 监听 `window` 的 `scroll`（capture），
 *   一滚动菜单就关，输入框会跟着消失。所以改名是**行内编辑**：关掉菜单，
 *   在「⋯」按钮原来的位置换成一个输入框（见 `RenameField`）。
 * - 删除：先二次确认。默认说明按删报告写（连带引用记录、不能恢复），删别的东西用 `deleteHint` 覆盖
 * - 研究空间卡片也用它：空间改名在空间详情页做，不传 `onRename` 就少这一项
 *
 * 浮层用 portal 挂到 `document.body`、按触发按钮的视口坐标定位：侧边栏的会话
 * 列表是 `overflow-y-auto`，挂在原地会被裁掉。滚动 / 缩放窗口时直接关掉，
 * 不追着按钮跑；Esc 关闭并把焦点还给触发按钮。
 */

const MENU_WIDTH = 208
const GAP = 6
const VIEWPORT_MARGIN = 8

const MENU_NS = 'argus.sessionMenu'

export interface SessionMenuProps {
  /** 会话名，拼进按钮的读屏名。 */
  name: string
  /** 删除确认里说删的是什么：「这次研究」「这组 3 轮研究」。 */
  deleteTarget: string
  /** 去删。返回 true = 删成功（失败时菜单留在确认页并提示）。 */
  onDelete: () => Promise<boolean>
  /** 是否已置顶（决定菜单里写「置顶」还是「取消置顶」）。 */
  pinned?: boolean
  /** 置顶 / 取消置顶。不传就不显示这一项。 */
  onTogglePin?: () => void
  /**
   * 改名。返回 true = 改成功（失败时输入框留着并提示）。
   * **不传就不显示「重命名」这一项**。
   */
  onRename?: (newName: string) => Promise<boolean>
  /** 触发按钮额外的类：控制它什么时候露出来（如悬停整行才出现）。 */
  triggerClassName?: string
  /** 删除确认里的后果说明。不传按删报告写。 */
  deleteHint?: string
}

type Step = 'menu' | 'confirm'

export function SessionMenu({
  name,
  deleteTarget,
  onDelete,
  pinned = false,
  onTogglePin,
  onRename,
  triggerClassName = '',
  deleteHint,
}: SessionMenuProps) {
  const t = useTranslations(MENU_NS)
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<Step>('menu')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  /** 行内改名的状态。改名不在菜单面板里做（见文件头注释）。 */
  const [renaming, setRenaming] = useState(false)
  const [renameFailed, setRenameFailed] = useState(false)
  const [renameBusy, setRenameBusy] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDialogElement>(null)
  /** 退出改名模式后要把焦点还给「⋯」按钮。 */
  const restoreFocusRef = useRef(false)

  const close = (restoreFocus: boolean) => {
    setOpen(false)
    setStep('menu')
    setFailed(false)
    if (restoreFocus) triggerRef.current?.focus()
  }

  useDismiss(open, triggerRef, panelRef, close)
  usePlacement(open, triggerRef, panelRef)

  // 打开 / 换页时把焦点放到第一个能点的按钮上（菜单页是「置顶」或「删除」，确认页是
  // 「取消」——误按回车不会直接删掉），键盘用户不用再找。
  useEffect(() => {
    if (!open) return
    const selector = step === 'menu' ? 'button:not(:disabled)' : 'button'
    panelRef.current?.querySelector<HTMLButtonElement>(selector)?.focus()
  }, [open, step])

  // 退出改名模式后把焦点还给「⋯」按钮——它这时才重新挂上，ref 在 effect 里才拿得到。
  useEffect(() => {
    if (renaming) return
    if (!restoreFocusRef.current) return
    restoreFocusRef.current = false
    triggerRef.current?.focus()
  }, [renaming])

  const confirmDelete = async () => {
    setBusy(true)
    setFailed(false)
    let ok = false
    try {
      ok = await onDelete()
    } finally {
      setBusy(false)
    }
    if (ok) close(false)
    else setFailed(true)
  }

  const cancelRename = () => {
    setRenaming(false)
    setRenameFailed(false)
    restoreFocusRef.current = true
  }

  const startRename = () => {
    close(false)
    setRenaming(true)
    setRenameFailed(false)
  }

  const submitRename = async (value: string) => {
    const trimmed = value.trim()
    // 只接受非空标题：去空白后为空就当取消（本轮不做「清除标题」）。
    if (!trimmed) {
      cancelRename()
      return
    }
    if (!onRename) return
    setRenameBusy(true)
    setRenameFailed(false)
    let ok = false
    try {
      ok = await onRename(trimmed)
    } catch {
      // 改名接口报错：留在输入框里，让用户看到提示再试。
      ok = false
    } finally {
      setRenameBusy(false)
    }
    if (ok) cancelRename()
    else setRenameFailed(true)
  }

  return (
    <>
      {renaming ? (
        <RenameField
          initial={name}
          busy={renameBusy}
          failed={renameFailed}
          onCancel={cancelRename}
          onSubmit={(value) => {
            void submitRename(value)
          }}
        />
      ) : (
        <button
          ref={triggerRef}
          type="button"
          aria-label={t('moreActions', { name })}
          aria-expanded={open}
          onClick={() => (open ? close(false) : setOpen(true))}
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-body-secondary transition-colors hover:bg-[color-mix(in_srgb,var(--text-title)_8%,transparent)] hover:text-title focus-visible:outline-2 focus-visible:outline-evidence ${
            open ? 'opacity-100' : triggerClassName
          }`}
        >
          <MoreHorizontal size={15} strokeWidth={2} aria-hidden="true" />
        </button>
      )}
      <BodyPortal>
        <AnimatePresence>
          {open ? (
            <m.dialog
              open
              ref={panelRef}
              aria-label={t('actions', { name })}
              variants={popoverVariants}
              initial="hidden"
              animate="visible"
              exit="hidden"
              transition={{ duration: 0.16, ease: EASE }}
              style={{ width: MENU_WIDTH }}
              // `<dialog open>` 的 UA 样式是 absolute + margin auto + 边框，这里全部覆盖掉。
              className="fixed inset-auto z-[60] m-0 origin-top-right rounded-[12px] border-0 bg-glass p-1.5 text-[13px] text-title shadow-popover backdrop-blur-[30px] backdrop-saturate-170"
            >
              {step === 'menu' ? (
                <MenuPanel
                  pinned={pinned}
                  onTogglePin={
                    onTogglePin
                      ? () => {
                          onTogglePin()
                          close(true)
                        }
                      : undefined
                  }
                  onRename={onRename ? startRename : undefined}
                  onDelete={() => setStep('confirm')}
                />
              ) : (
                <ConfirmPanel
                  target={deleteTarget}
                  hint={deleteHint ?? t('defaultDeleteHint')}
                  busy={busy}
                  failed={failed}
                  onCancel={() => close(true)}
                  onConfirm={() => {
                    void confirmDelete()
                  }}
                />
              )}
            </m.dialog>
          ) : null}
        </AnimatePresence>
      </BodyPortal>
    </>
  )
}

/** 挂到 `document.body`。服务端渲染时没有 document，什么都不渲染（菜单本来就是关着的）。 */
function BodyPortal({ children }: { children: ReactNode }) {
  return typeof document === 'undefined' ? null : createPortal(children, document.body)
}

const ITEM =
  'flex h-8 w-full items-center gap-2 rounded-[8px] px-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-evidence'

function MenuPanel({
  pinned,
  onTogglePin,
  onRename,
  onDelete,
}: {
  pinned: boolean
  onTogglePin?: () => void
  onRename?: () => void
  onDelete: () => void
}) {
  const t = useTranslations(MENU_NS)
  const tc = useTranslations('common')
  return (
    <div className="flex flex-col">
      {onTogglePin ? (
        <button type="button" onClick={onTogglePin} className={`${ITEM} hover:bg-muted`}>
          {pinned ? (
            <PinOff size={14} strokeWidth={1.9} aria-hidden="true" />
          ) : (
            <Pin size={14} strokeWidth={1.9} aria-hidden="true" />
          )}
          {pinned ? t('unpin') : t('pin')}
        </button>
      ) : null}
      {onRename ? (
        <button type="button" onClick={onRename} className={`${ITEM} hover:bg-muted`}>
          <PenLine size={14} strokeWidth={1.9} aria-hidden="true" />
          {t('rename')}
        </button>
      ) : null}
      <button type="button" onClick={onDelete} className={`${ITEM} text-caution hover:bg-caution-bg`}>
        <Trash2 size={14} strokeWidth={1.9} aria-hidden="true" />
        {tc('delete')}
      </button>
    </div>
  )
}

/**
 * 行内改名的输入框。**在菜单面板外面**——面板一滚动就关，输入框放里面会消失。
 *
 * Esc 取消、Enter 提交、焦点自动落进来并全选。失败时输入框留着，下面给一行提示。
 */
function RenameField({
  initial,
  busy,
  failed,
  onCancel,
  onSubmit,
}: {
  initial: string
  busy: boolean
  failed: boolean
  onCancel: () => void
  onSubmit: (value: string) => void
}) {
  const t = useTranslations(MENU_NS)
  const [value, setValue] = useState(initial)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.focus()
    el.select()
  }, [])

  return (
    <span className="flex shrink-0 flex-col items-stretch gap-0.5">
      <input
        ref={inputRef}
        type="text"
        value={value}
        disabled={busy}
        aria-label={t('newTitle')}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            onCancel()
          } else if (e.key === 'Enter') {
            e.preventDefault()
            onSubmit(value)
          }
        }}
        className="h-6 w-[132px] max-w-full rounded-[6px] border-[0.5px] border-strong bg-surface px-1.5 text-[13px] text-title outline-none focus-visible:ring-2 focus-visible:ring-evidence disabled:opacity-60"
      />
      {failed ? (
        <span role="alert" className="text-[12px] leading-4 text-caution">
          {t('renameFailed')}
        </span>
      ) : null}
    </span>
  )
}

function ConfirmPanel({
  target,
  hint,
  busy,
  failed,
  onCancel,
  onConfirm,
}: {
  target: string
  hint: string
  busy: boolean
  failed: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const t = useTranslations(MENU_NS)
  const tc = useTranslations('common')
  return (
    <div className="px-2 pt-1.5 pb-1">
      <p className="m-0 text-[13px] font-semibold">{t('confirmDelete', { target })}</p>
      <p className="mt-1 mb-0 text-[12.5px] leading-[19px] text-body-secondary">{hint}</p>
      {failed ? (
        <p role="alert" className="mt-1.5 mb-0 text-[12.5px] text-caution">
          {t('deleteFailed')}
        </p>
      ) : null}
      <div className="mt-2.5 flex justify-end gap-1.5">
        <button
          type="button"
          onClick={onCancel}
          className="h-7 rounded-pill bg-muted px-3 text-[12.5px] text-control focus-visible:outline-2 focus-visible:outline-evidence"
        >
          {tc('cancel')}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="h-7 rounded-pill bg-btn-primary px-3 text-[12.5px] font-medium text-btn-primary-text disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-evidence"
        >
          {busy ? t('deleting') : tc('delete')}
        </button>
      </div>
    </div>
  )
}

/** 点外面、按 Esc、滚动或缩放窗口时关闭。 */
function useDismiss(
  open: boolean,
  triggerRef: RefObject<HTMLButtonElement | null>,
  panelRef: RefObject<HTMLDialogElement | null>,
  close: (restoreFocus: boolean) => void,
) {
  const closeRef = useRef(close)
  useEffect(() => {
    closeRef.current = close
  })

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      closeRef.current(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current(true)
    }
    const onMove = () => closeRef.current(false)
    if (open) {
      document.addEventListener('pointerdown', onPointerDown)
      document.addEventListener('keydown', onKeyDown)
      // capture：侧边栏列表、研究记录页的面板各自滚动，冒泡不到 window。
      // oxlint-disable-next-line github/prefer-observers -- 要的是「一滚就关」：IntersectionObserver 只在越过阈值时回调，感知不到小幅滚动
      window.addEventListener('scroll', onMove, true)
      // oxlint-disable-next-line github/prefer-observers -- 窗口缩放后按钮位置变了，菜单直接关掉；ResizeObserver 观察的是元素尺寸，不是视口
      window.addEventListener('resize', onMove)
    }
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', onMove, true)
      window.removeEventListener('resize', onMove)
    }
  }, [open, triggerRef, panelRef])
}

/**
 * 浮层贴着触发按钮的右下方；下方放不下就翻到上方，左右夹在视口内。
 * 直接写 DOM 的 top/left：这是一次纯布局测量，放进 state 会先画在错位置再跳。
 */
function usePlacement(
  open: boolean,
  triggerRef: RefObject<HTMLButtonElement | null>,
  panelRef: RefObject<HTMLDialogElement | null>,
) {
  useLayoutEffect(() => {
    const trigger = triggerRef.current
    const panel = panelRef.current
    if (!open || !trigger || !panel) return
    const rect = trigger.getBoundingClientRect()
    const height = panel.offsetHeight
    const below = rect.bottom + GAP
    const top = below + height > window.innerHeight - VIEWPORT_MARGIN ? rect.top - GAP - height : below
    const left = Math.min(
      Math.max(rect.right - MENU_WIDTH, VIEWPORT_MARGIN),
      window.innerWidth - MENU_WIDTH - VIEWPORT_MARGIN,
    )
    panel.style.top = `${Math.max(top, VIEWPORT_MARGIN)}px`
    panel.style.left = `${left}px`
  })
}
