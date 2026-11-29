'use client'

import { AnimatePresence, m } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'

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
 *   卡片从下方 8px 升起淡入（0.18 秒）。角标靠近正文栏左边时，向左 278px
 *   会伸出内容面板被裁掉——打开时量一次，超出就往回推，小三角反向移动
 *   保持指着角标（见 `useKeepInside`）
 * - 鼠标离开 160ms 后才收起：从角标移进卡片要经过 10px 空隙，立即收会闪掉，
 *   卡片里的「打开原文」就点不到了
 *
 * 键盘可达：聚焦时同样弹出（设计规范「键盘聚焦角标时同样弹出」）。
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
  const [open, setOpen] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cardRef = useRef<HTMLSpanElement>(null)
  const caretRef = useRef<HTMLSpanElement>(null)
  useKeepInside(open, cardRef, caretRef)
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

  const tone = toneOf(doubtful, open)

  return (
    <span
      className="relative mx-0.5 inline-block align-[2px]"
      onMouseEnter={show}
      onMouseLeave={hide}
    >
      <button
        type="button"
        onClick={onClick}
        onFocus={show}
        onBlur={hide}
        aria-label={`引用 ${n}`}
        // oxlint-disable-next-line react-doctor/no-tiny-text -- 画板值：17px 角标里的数字就是 10.5px
        className={`inline-flex h-[17px] w-[17px] items-center justify-center rounded-cite p-0 text-[10.5px] leading-none font-semibold transition-[background-color,box-shadow] duration-(--dur-hover) ${tone}`}
      >
        {n}
      </button>

      <AnimatePresence>
        {open && popover ? (
          <m.span
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.18, ease: EASE }}
            ref={cardRef}
            className="absolute top-[27px] left-[-278px] z-30 block"
          >
            <span
              ref={caretRef}
              aria-hidden="true"
              className="absolute top-[-6px] left-[280px] z-10 h-3 w-3 rotate-45 bg-surface shadow-[-0.5px_-0.5px_0_var(--caret-edge)]"
            />
            {popover}
          </m.span>
        ) : null}
      </AnimatePresence>
    </span>
  )
}

/** 卡片默认相对角标的左偏移与小三角位置（画板值，与上面的类名一致）。 */
const CARD_LEFT = -278
const CARET_LEFT = 280
/** 卡片离裁剪边界至少留的空隙；小三角离卡片两端至少留的距离。 */
const EDGE_GAP = 12
const CARET_INSET = 16

/**
 * 卡片打开时把它推回最近的裁剪容器以内。
 *
 * 直接改 DOM 的 `left` 而不是存 state：这是一次纯布局测量，放进 state 会
 * 多一轮渲染、先画在错位置再跳回来（闪一下）。`useLayoutEffect` 在浏览器
 * 绘制前执行，用户看不到错位的那一帧。
 */
function useKeepInside(
  open: boolean,
  cardRef: RefObject<HTMLSpanElement | null>,
  caretRef: RefObject<HTMLSpanElement | null>,
) {
  useLayoutEffect(() => {
    const card = cardRef.current
    const caret = caretRef.current
    if (!open || !card || !caret) return
    const rect = card.getBoundingClientRect()
    const bounds = clipBoundsOf(card)
    const overLeft = bounds.left + EDGE_GAP - rect.left
    const overRight = rect.right - (bounds.right - EDGE_GAP)
    const shift = overLeft > 0 ? overLeft : -Math.max(0, overRight)
    const caretLeft = Math.min(Math.max(CARET_LEFT - shift, CARET_INSET), rect.width - CARET_INSET)
    card.style.left = `${CARD_LEFT + shift}px`
    caret.style.left = `${caretLeft}px`
  }, [open, cardRef, caretRef])
}

/** 最近一个会裁剪内容的祖先（overflow 不是 visible）的边界；都没有就用视口。 */
function clipBoundsOf(el: HTMLElement): DOMRect {
  for (let node = el.parentElement; node; node = node.parentElement) {
    if (getComputedStyle(node).overflowX !== 'visible') return node.getBoundingClientRect()
  }
  return new DOMRect(0, 0, window.innerWidth, window.innerHeight)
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
