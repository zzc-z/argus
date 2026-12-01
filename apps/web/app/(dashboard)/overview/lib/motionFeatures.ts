/**
 * 分段控件滑块用的 `layoutId` 属于布局动画，全站的 `LazyMotion` 只带了 `domAnimation`，
 * 不含它；这里单独导出 `domMax`，由 `LazyMotion` 按需异步加载，不进首屏包。
 */
export { domMax as default } from 'motion/react'
