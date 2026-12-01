import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/**
 * 加载态的原子：不转圈、不呼吸、不给编造的百分比。各页的专属骨架
 * （`app/(dashboard)/<页>/components/*Skeleton`）用这些原子拼出自己的版式，
 * 这里不放任何页面版式。
 *
 * - `LoaderFrame`：骨架的外层。负责读屏播报与「等 0.2s 再淡入」。
 * - `SkeletonBar` / `SkeletonBlock`：一行字 / 一块形状的占位，带扫光。
 * - `SkeletonToolbar`：工具栏的静态轮廓，几何照 `components/shell/Toolbar`。
 * - `Loader`：区块内一行加载提示，柔光扫过文字本身。
 *
 * 动效（keyframes 在 globals.css 的 @theme）：
 * - 等 0.2s 再淡入（`animate-loader-in`），短加载根本不露面，避免一闪而过。
 * - 扫光 1.8s 一轮（`animate-loader-shimmer`）。骨架用 `bg-fixed`，
 *   让多根条共用同一道以视口为坐标的光，而不是各扫各的。
 * - 减少动态效果：去掉扫光、退回静态底色；仍保留 0.2s 延迟，但出现时直接切换。
 *
 * 没有 hooks，可直接用在 Server Component（如 `loading.tsx`）里。
 */

const APPEAR = 'animate-loader-in motion-reduce:[animation-duration:0s]'

/**
 * 扫光（--sidebar-active 亮暗两套都是白色半透明叠层）。设计规范写「没有呼吸灯和闪烁光标」，
 * 扫光去留未定——要去掉只删这一个常量里除 `bg-muted` 以外的部分。
 */
const SHIMMER =
  'bg-muted bg-fixed bg-[linear-gradient(100deg,transparent_35%,var(--sidebar-active)_50%,transparent_65%)] bg-[length:250%_100%] animate-loader-shimmer motion-reduce:animate-none motion-reduce:bg-none'

export interface LoaderFrameProps {
  /** 给读屏器的文字。 */
  label: string
  className?: string
  children: ReactNode
}

/**
 * 骨架外层：读屏只听到 `label`，骨架本身对读屏隐藏；整块等 0.2s 再淡入。
 * 版式（内边距、最大宽度）交给 `className`，因为各页不同。
 */
export function LoaderFrame({ label, className, children }: LoaderFrameProps) {
  return (
    <div aria-busy="true" className={cn(APPEAR, className)}>
      <output aria-live="polite" className="sr-only">
        {label}
      </output>
      <div aria-hidden="true" className="contents">
        {children}
      </div>
    </div>
  )
}

/** 一行字的占位：默认 12px 高；宽度、高度、外边距由 `className` 给。 */
export function SkeletonBar({ className }: { className?: string }) {
  return <span className={cn(SHIMMER, 'block h-3 rounded-[6px]', className)} />
}

/** 一块形状的占位（头像、按钮、卡片、图标位）：尺寸与圆角由 `className` 给。 */
export function SkeletonBlock({ className }: { className?: string }) {
  return <span className={cn(SHIMMER, 'block rounded-[8px]', className)} />
}

export interface SkeletonToolbarProps {
  /** 已知的页面名直接写出来（与真工具栏同位置同字号，到达时不变）；不给就画一根条。 */
  title?: string
  crumb?: string
  /** 搜索框的占位文字；不给 = 该页工具栏没有搜索框。 */
  search?: string
  /** 是否有「添加」按钮位。 */
  add?: boolean
}

/**
 * 工具栏的静态轮廓：54px 高、左 24px 右 14px、间距 6px，右端是「更多」胶囊。
 * 不放可交互控件——加载期间点了也没有效果，不如不给。立刻显示，不走延迟淡入。
 */
export function SkeletonToolbar({ title, crumb, search, add = false }: SkeletonToolbarProps) {
  return (
    <div aria-hidden="true" className="flex h-toolbar shrink-0 items-center gap-1.5 pr-3.5 pl-6 text-title">
      {title ? (
        <span className="min-w-0 truncate text-[14px] font-semibold">
          {crumb ? <span className="font-medium text-body-tertiary">{crumb} › </span> : null}
          {title}
        </span>
      ) : (
        <SkeletonBar className="h-3.5 w-40" />
      )}
      <span className="flex-1" />
      {search ? (
        <span className="mr-1 flex h-[30px] w-[220px] items-center gap-[7px] rounded-pill bg-toolbar-search px-2.5 text-[13px] text-toolbar-search-text">
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-4-4" />
          </svg>
          {search}
        </span>
      ) : null}
      {add ? <SkeletonBlock className="mr-1.5 h-[30px] w-[100px] rounded-pill" /> : null}
      <span className="h-8 w-[38px] rounded-pill bg-toolbar-pill shadow-toolbar-pill" />
    </div>
  )
}

export interface LoaderProps {
  /** 显示的文字（同时给读屏器）。 */
  label?: string
  className?: string
}

/** 区块内一行加载提示。外边距与对齐交给调用处（`className`），因为各处所在的版式不同。 */
export function Loader({ label = '正在加载…', className }: LoaderProps) {
  return (
    <output aria-live="polite" className={cn(APPEAR, 'block text-[13px]', className)}>
      <span className="animate-loader-shimmer bg-[linear-gradient(90deg,var(--text-tertiary)_40%,var(--text-secondary)_50%,var(--text-tertiary)_60%)] bg-[length:250%_100%] bg-clip-text text-transparent motion-reduce:animate-none motion-reduce:bg-none motion-reduce:text-body-tertiary">
        {label}
      </span>
    </output>
  )
}
