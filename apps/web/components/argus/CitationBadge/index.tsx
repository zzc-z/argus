'use client'

import { AnimatePresence, m } from 'motion/react'
import { useState } from 'react'

import { DURATION, EASE, HIGHLIGHT_SWEEP, HIGHLIGHT_SWEEP_FULL, popoverVariants } from '@/lib/motion'

/**
 * 正文里的行内引用角标。
 *
 * 设计稿的规格（docs/design/handoff/docs/design-spec.md §研究页）：
 * 17px、圆角 5px 的小方块——平时浅绿底，悬停时变**实心绿并带一圈光晕**；
 * 被引用的句子同时铺一道浅绿荧光笔底色。
 *
 * 悬停卡（来源、标题、原文、「打开原文 ↗」）由页面提供——这里只管角标
 * 本身与它的展开状态。
 *
 * 键盘可达：focus 时同样弹出（设计规范明写「键盘聚焦角标时同样弹出」）。
 */

export interface CitationBadgeProps {
  /** 角标编号，与正文里的 `[n]` 对应。 */
  n: number
  /** 引用表里有没有这个编号。没有时渲染成裸字符。 */
  resolvable: boolean
  /** 点击回调。 */
  onClick?: () => void
  /** 悬停 / 聚焦时弹出的来源卡。 */
  popover?: React.ReactNode
  /** 该引用是否「存疑」（后端 faithfulness 校验判定为无原文支持）。 */
  doubtful?: boolean
}

export function CitationBadge({
  n,
  resolvable,
  onClick,
  popover,
  doubtful = false,
}: CitationBadgeProps) {
  const [open, setOpen] = useState(false)

  if (!resolvable) {
    // 正文里的 `[n]` 只是 prompt 里的软约束，模型会编造越界编号。
    // 给一个点了没反应的按钮会让用户以为页面坏了——裸字符反而让用户
    // 看出「这个号是模型自己编的」。
    return <span className="font-code text-body-tertiary">[{n}]</span>
  }

  const tone = doubtful
    ? 'border-caution text-caution'
    : 'border-evidence-tint bg-evidence-tint text-evidence-text'

  return (
    <span
      className="relative inline-flex align-baseline"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={onClick}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        aria-label={`引用 ${n}`}
        className={`inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-cite border px-1 font-code text-[11px] leading-none transition-all duration-150 ${tone} ${
          open && !doubtful
            ? 'border-evidence bg-evidence text-white shadow-[0_0_0_3px_var(--green-halo)]'
            : ''
        }`}
      >
        {n}
      </button>

      <AnimatePresence>
        {open && popover ? (
          <m.span
            variants={popoverVariants}
            initial="hidden"
            animate="visible"
            exit="hidden"
            transition={{ duration: DURATION.hover, ease: EASE }}
            className="absolute bottom-full left-1/2 z-30 mb-2 -translate-x-1/2"
          >
            {popover}
          </m.span>
        ) : null}
      </AnimatePresence>
    </span>
  )
}

/**
 * 被引句子的荧光笔底色。
 *
 * 展开时从左往右扫过（设计稿的记忆点之一）。用 CSS 的 background-size
 * 过渡实现，不必上 Motion。
 */
export function CitationHighlight({
  active,
  children,
}: {
  active: boolean
  children: React.ReactNode
}) {
  return (
    <span
      style={{
        ...HIGHLIGHT_SWEEP,
        ...(active ? HIGHLIGHT_SWEEP_FULL : {}),
        backgroundImage: 'linear-gradient(var(--green-highlight), var(--green-highlight))',
        borderRadius: 2,
        boxDecorationBreak: 'clone',
      }}
    >
      {children}
    </span>
  )
}
