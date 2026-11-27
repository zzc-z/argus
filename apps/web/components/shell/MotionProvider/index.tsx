'use client'

import { MotionConfig } from 'motion/react'

/**
 * 全站动效开关。
 *
 * `reducedMotion="user"`：系统开了「减少动态效果」时，Motion 会跳过位移 /
 * 缩放类动画、直接到终态。设计规范的原话是「系统开了减少动态效果时，
 * 全部改为直接切换」。
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>
}
