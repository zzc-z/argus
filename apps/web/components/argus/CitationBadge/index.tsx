'use client'

import { AnimatePresence, m } from 'motion/react'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'use-intl'

import { EASE } from '@/lib/motion'

/**
 * 正文里的行内引用角标。
 *
 * 逐项照设计稿 `docs/design/handoff/screens/research/MacV3.dc.html`
 * （暗色 `dark/MacV3Dark.dc.html`）与 `ResearchDone.dc.html`：
 *
 * - 17px、圆角 5px 的小方块，数字 10.5px / 600；外层上移 2px、左右各留 2px
 * - 平时浅绿底深绿字；悬停或聚焦时实心绿白字 + 3px 荧光色光晕（0.16 秒过渡）
 * - 存疑：1.5px 琥珀描边的空心方块
 * - 悬停卡在角标下方 27px、向左偏 278px，顶部一个小三角指着角标；
 *   卡片从下方 8px 升起淡入（0.18 秒）。
 *
 *   卡片用 `createPortal` 挂到 `document.body`、`position: fixed` 按角标的视口坐标定位
 *   （见 `usePlaceCard`）：角标在表格里时，表格外包的 `overflow-x-auto` 会让纵向也变成
 *   裁剪，挂在角标旁边的卡片会被截掉下半截。左右夹在视口内，小三角反向移动保持指着角标；
 *   下方放不下就翻到角标上方，小三角改到卡片底部。滚动 / 窗口变化 / 卡片变高时重算
 * - 鼠标离开 160ms 后才收起：从角标移进卡片要经过 10px 空隙，立即收会闪掉，
 *   卡片里的「打开原文」就点不到了
 *
 * 键盘可达：聚焦时同样弹出（设计规范「键盘聚焦角标时同样弹出」）。卡片挂在 body 末尾，
 * Tab 顺序里它在整页最后——所以 Tab 由这里接管：角标上按 Tab 进卡片，卡片最后一个
 * 可聚焦元素上按 Tab 回到角标之后，Shift+Tab 从卡片第一个元素回到角标，Esc 收起回到角标。
 */

export interface CitationBadgeProps {
  /** 角标编号，与正文里的 `[n]` 对应。 */
  n: number
  /** 引用表里有没有这个编号。没有时渲染成裸字符。 */
  resolvable: boolean
  /** 点击回调。 */
  onClick?: () => void
  /** 悬停 / 聚焦时弹出的来源卡（卡片本体，不含定位与小三角）。 */
  popover?: ReactNode
  /** 该引用是否「存疑」（后端 faithfulness 校验判定为无原文支撑）。 */
  doubtful?: boolean
  /** 展开 / 收起时通知调用方——正文用它给被引句子铺荧光笔底色。 */
  onOpenChange?: (open: boolean) => void
}

/** 卡片里可以 Tab 到的元素。 */
const FOCUSABLE = 'a[href], button:not([disabled])'

/** 收起延迟（画板 closeCite 的 160ms）。 */
const CLOSE_DELAY_MS = 160

/** 三种外观：平时 / 展开 / 存疑。查表而不是嵌套三元。 */
const TONE = {
  idle: 'bg-evidence-tint text-evidence-text',
  open: 'bg-evidence text-white shadow-[0_0_0_3px_var(--green-highlight)]',
  doubtful: 'border-[1.5px] border-caution bg-surface text-caution',
} as const

export function CitationBadge({
  n,
  resolvable,
  onClick,
  popover,
  doubtful = false,
  onOpenChange,
}: CitationBadgeProps) {
  const tBadge = useTranslations('argus.citation')
  const [open, setOpen] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const caretRef = useRef<HTMLSpanElement>(null)
  usePlaceCard(open && Boolean(popover), buttonRef, cardRef, caretRef)
  // onOpenChange 每次渲染都可能是新函数；用 ref 读最新的，不让它进依赖。
  const onOpenChangeRef = useRef(onOpenChange)
  useEffect(() => {
    onOpenChangeRef.current = onOpenChange
  })

  useEffect(() => {
    const t = timer
    return () => {
      if (t.current !== null) clearTimeout(t.current)
    }
  }, [])

  if (!resolvable) {
    // 正文里的 `[n]` 只是 prompt 里的软约束，模型会编造越界编号。
    // 给一个点了没反应的按钮会让用户以为页面坏了——裸字符反而让用户
    // 看出「这个号是模型自己编的」。
    return <span className="font-code text-body-tertiary">[{n}]</span>
  }

  const show = () => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    setOpen(true)
    onOpenChangeRef.current?.(true)
  }
  const hide = () => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      setOpen(false)
      onOpenChangeRef.current?.(false)
      timer.current = null
    }, CLOSE_DELAY_MS)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const button = buttonRef.current
    const card = cardRef.current
    if (!open || !button || !card) return
    if (event.key === 'Escape') {
      // 先把焦点还给角标（会触发 show），再收起——同一事件里批量更新，后者生效。
      button.focus()
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = null
      setOpen(false)
      onOpenChangeRef.current?.(false)
      return
    }
    if (event.key !== 'Tab') return
    const items = [...card.querySelectorAll<HTMLElement>(FOCUSABLE)]
    const first = items.at(0)
    if (!first) return
    if (event.target === button && !event.shiftKey) {
      event.preventDefault()
      first.focus()
    } else if (event.target === first && event.shiftKey) {
      event.preventDefault()
      button.focus()
    } else if (event.target === items.at(-1) && !event.shiftKey) {
      // 不拦默认行为：焦点先回到角标，浏览器再从角标往后走一格。
      button.focus()
    }
  }

  const tone = toneOf(doubtful, open)

  // 挂到 body：React 合成事件仍沿组件树冒泡，鼠标从角标移进卡片时外层的
  // onMouseEnter / onMouseLeave 照常判定「没离开」。服务端渲染没有 document，
  // 但卡片只在打开（用户交互）后才有内容，什么都不渲染即可。
  const card = (
    <BodyPortal>
      <AnimatePresence>
        {open && popover ? (
          <m.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.18, ease: EASE }}
            ref={cardRef}
            onKeyDown={handleKeyDown}
            className="fixed top-0 left-0 z-50 block"
          >
            <span
              ref={caretRef}
              aria-hidden="true"
              className="absolute top-[-6px] left-[280px] z-10 h-3 w-3 rotate-45 bg-surface shadow-[-0.5px_-0.5px_0_var(--caret-edge)] data-[side=above]:top-auto data-[side=above]:bottom-[-6px] data-[side=above]:shadow-[0.5px_0.5px_0_var(--caret-edge)]"
            />
            {popover}
          </m.div>
        ) : null}
      </AnimatePresence>
    </BodyPortal>
  )

  return (
    <span
      className="relative mx-0.5 inline-block align-[2px]"
      onMouseEnter={show}
      onMouseLeave={hide}
      // 焦点事件挂在外层（React 事件沿组件树冒泡，含 portal 里的卡片）：焦点从角标
      // 移到卡片里的按钮时，blur 排的收起被紧随其后的 focus 取消，卡片不会在点击中途消失。
      onFocus={show}
      onBlur={hide}
    >
      <button
        ref={buttonRef}
        type="button"
        onClick={onClick}
        onKeyDown={handleKeyDown}
        aria-label={tBadge('label', { n })}
        // oxlint-disable-next-line react-doctor/no-tiny-text -- 画板值：17px 角标里的数字就是 10.5px
        className={`inline-flex h-[17px] w-[17px] items-center justify-center rounded-cite p-0 text-[10.5px] leading-none font-semibold transition-[background-color,box-shadow] duration-(--dur-hover) ${tone}`}
      >
        {n}
      </button>

      {card}
    </span>
  )
}

/** 挂到 `document.body`。服务端渲染没有 document，什么都不渲染（卡片本来只在用户交互后才有内容）。 */
function BodyPortal({ children }: { children: ReactNode }) {
  return typeof document === 'undefined' ? null : createPortal(children, document.body)
}

/** 卡片离视口边缘至少留的空隙；小三角离卡片两端至少留的距离。 */
const EDGE_GAP = 12
const CARET_INSET = 16
/** 卡片相对角标左缘的偏移、与角标的垂直间距、小三角宽度（画板值）。 */
const CARD_LEFT = -278
const CARD_GAP = 10
const CARET_SIZE = 12

/**
 * 卡片打开时按角标的视口坐标摆位（卡片是 `position: fixed`，挂在 body 上）。
 *
 * 直接改 DOM 的 `left` / `top` 而不是存 state：这是纯布局测量，放进 state 会多一轮渲染、
 * 先画在错位置再跳回来（闪一下）。`useLayoutEffect` 在浏览器绘制前执行，用户看不到错位的那一帧。
 *
 * 滚动（捕获阶段，内层滚动容器的 scroll 不冒泡）、窗口变化、卡片尺寸变化（原文取回后变高）时重算。
 */
function usePlaceCard(
  active: boolean,
  buttonRef: RefObject<HTMLButtonElement | null>,
  cardRef: RefObject<HTMLDivElement | null>,
  caretRef: RefObject<HTMLSpanElement | null>,
) {
  useLayoutEffect(() => {
    const place = () => {
      const button = buttonRef.current
      const card = cardRef.current
      const caret = caretRef.current
      if (!button || !card || !caret) return
      const anchor = button.getBoundingClientRect()
      // offsetWidth / offsetHeight 不含 transform——入场动画的 8px 位移不该算进尺寸。
      const width = card.offsetWidth
      const height = card.offsetHeight
      const viewW = document.documentElement.clientWidth
      const viewH = document.documentElement.clientHeight

      const left = Math.max(EDGE_GAP, Math.min(anchor.left + CARD_LEFT, viewW - width - EDGE_GAP))
      const spaceBelow = viewH - anchor.bottom
      const above = height + CARD_GAP + EDGE_GAP > spaceBelow && anchor.top > spaceBelow
      const top = above ? anchor.top - CARD_GAP - height : anchor.bottom + CARD_GAP
      // 小三角的中心对准角标中心，再夹在卡片两端以内。
      const caretLeft = Math.min(
        Math.max(anchor.left + anchor.width / 2 - left - CARET_SIZE / 2, CARET_INSET),
        width - CARET_INSET,
      )

      card.style.left = `${left}px`
      card.style.top = `${top}px`
      caret.style.left = `${caretLeft}px`
      caret.dataset.side = above ? 'above' : 'below'
    }

    // 没打开时不挂任何监听；清理函数照样返回（removeEventListener 对没挂过的是空操作），
    // 这样 effect 的所有分支返回同一种东西。
    const observer = active ? new ResizeObserver(place) : null
    if (active) {
      place()
      // oxlint-disable-next-line github/prefer-observers -- 要跟随的是任意祖先滚动容器的滚动位置，IntersectionObserver 只报可见比例，给不出坐标
      window.addEventListener('scroll', place, true)
      // oxlint-disable-next-line github/prefer-observers -- 视口宽高变化：ResizeObserver 观察不到视口高度（html 高度由内容决定），而翻上翻下要用视口高度
      window.addEventListener('resize', place)
      if (cardRef.current) observer?.observe(cardRef.current)
    }
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
      observer?.disconnect()
    }
  }, [active, buttonRef, cardRef, caretRef])
}

function toneOf(doubtful: boolean, open: boolean): string {
  if (doubtful) return TONE.doubtful
  return open ? TONE.open : TONE.idle
}

/**
 * 被引句子的荧光笔底色。
 *
 * 画板的做法：句子底部 9px 的内阴影（`inset 0 -9px 0`），展开时铺上荧光绿，
 * 收起时透明，0.16 秒过渡；跨行时每行都铺（box-decoration-break: clone）。
 */
export function CitationHighlight({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <span
      className={`rounded-[3px] [box-decoration-break:clone] transition-shadow duration-(--dur-hover) ${
        active ? 'shadow-[inset_0_-9px_0_var(--green-highlight)]' : 'shadow-[inset_0_-9px_0_transparent]'
      }`}
    >
      {children}
    </span>
  )
}
