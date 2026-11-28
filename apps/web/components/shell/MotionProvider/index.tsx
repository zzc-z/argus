'use client'

import { LazyMotion, MotionConfig, domAnimation } from 'motion/react'

/**
 * 全站动效开关。
 *
 * `reducedMotion="user"`：系统开了「减少动态效果」时，Motion 会跳过位移 /
 * 缩放类动画、直接到终态。设计规范的原话是「系统开了减少动态效果时，
 * 全部改为直接切换」。
 *
 * `LazyMotion + domAnimation`：只加载用得上的动画能力（把 `motion` 换成
 * `m`），不带整套 motion 的运行时——motion 的完整版约 30kb，页面首屏
 * 不该为动效付这个代价。
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  )
}
