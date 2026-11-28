/**
 * 全站动效预设。
 *
 * 设计规范（docs/design/handoff/docs/design-spec.md §动效与文案）只允许两类动效：
 *
 * 1. **入场**——上移 6px + 淡入，多个条目错开约 50ms 依次出现。
 * 2. **操作反馈**——展开 / 收起 0.24 秒。
 *
 * 规范明确**不做**：逐字动画、闪烁光标、悬停上浮、成功时脉冲或抖动。
 * 所以这里没有「弹跳」「脉冲」类预设——要加之前先确认它符合上面两条。
 *
 * 时长与缓动取自设计 token（globals.css 的 --dur-* / --ease-out），
 * **不在组件里写散落的数字**——全站节奏要一致，改这里一处就够。
 *
 * 系统开了「减少动态效果」时，`MotionConfig reducedMotion="user"`
 * （components/shell/MotionProvider）会让 Motion 跳过位移 / 缩放动画，
 * 直接到终态。组件里不需要自己判断这个开关。
 */

import type { Transition, Variants } from 'motion/react'

/**
 * 动效时长（秒）。
 *
 * **必须是数字**——Motion 的 `duration` 不接受 CSS 变量的字符串形式。
 * 这三个值与 globals.css 的 `--dur-enter` / `--dur-fold` / `--dur-hover`
 * 一一对应（0.42 / 0.24 / 0.16 秒）；CSS 变量那一份给纯 CSS 过渡用
 * （荧光笔扫过、hover 反馈），JS 这一份给 Motion 用。
 *
 * 改节奏时**两处都要改**——CSS 变量改不了 JS 里的数字。
 */
export const DURATION = {
  /** 入场：上移 6px + 淡入 */
  enter: 0.42,
  /** 展开 / 收起 */
  fold: 0.24,
  /** hover 反馈 */
  hover: 0.16,
} as const

/**
 * 缓动曲线（对应设计 token 的 `--ease-out`）。
 *
 * Motion 的 `ease` 要贝塞尔数组或具名缓动，不接受 CSS 变量字符串。
 */
export const EASE: [number, number, number, number] = [0.2, 0.7, 0.2, 1]

/** 统一的过渡曲线。height 动画要显式给 ease，否则浏览器默认的 linear 很生硬。 */
export const transition: Transition = {
  duration: DURATION.fold,
  ease: EASE,
}

/**
 * 入场：上移 6px + 淡入。
 *
 * `initial="hidden"` 时元素以 6px 下方、透明度 0 的状态出现，
 * `animate="visible"` 时归位。
 */
export const enterVariants: Variants = {
  hidden: { opacity: 0, y: 6 },
  visible: { opacity: 1, y: 0 },
}

/**
 * 列表错开入场。
 *
 * 设计规范说「错开约 50ms」——把 `staggerChildren` 设成 0.05，
 * 父容器用 `variants` + `staggerChildren` 即可。
 */
export const staggerContainer: Variants = {
  hidden: {},
  visible: {
    transition: { staggerChildren: 0.05, delayChildren: 0.05 },
  },
}

/**
 * 展开 / 收起：高度从 0 到 auto。
 *
 * Motion 支持 `height: 'auto'` 动画（它会测量实际高度）。
 * 收起时先淡出再折叠，视觉上更干净。
 */
export const collapseVariants: Variants = {
  collapsed: { height: 0, opacity: 0 },
  expanded: { height: 'auto', opacity: 1 },
}

/** 弹层：0.96 → 1 缩放淡入。悬停引用角标弹出的来源卡用它。 */
export const popoverVariants: Variants = {
  hidden: { opacity: 0, scale: 0.96 },
  visible: { opacity: 1, scale: 1 },
}

/**
 * 荧光笔扫过：被引句子的底色从左往右铺开。
 *
 * 用 background-size 从 0% 到 100% 过渡（CSS 动画即可，不必上 Motion）。
 * 规范说「荧光笔扫过」是记忆点，但它的视觉是纯 CSS 效果，
 * 用 CSS transition 更省——Motion 只管位移与缩放。
 */
export const HIGHLIGHT_SWEEP = {
  backgroundSize: '0% 100%',
  transition: 'background-size var(--dur-hover) var(--ease-out)',
} as const

export const HIGHLIGHT_SWEEP_FULL = {
  backgroundSize: '100% 100%',
} as const
