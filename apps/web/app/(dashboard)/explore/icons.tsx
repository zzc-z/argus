/**
 * 研究页画板里的内联 SVG 图标。
 *
 * 画板的 path 原样搬来：lucide 的同名图标（Check / TriangleAlert / Search / Globe）
 * 外形或圆角与画板不同，而设计要求形状一致。`stroke="currentColor"`，颜色由调用方的
 * token 类决定；宽高与线宽按画板各处的取值由参数给。
 */

import type { ReactNode } from 'react'

export interface IconProps {
  /** 边长（px）。 */
  size: number
  /** 线宽（画板各处不同：2 / 2.2 / 2.4 / 2.6 / 3.4 / 3.8）。 */
  strokeWidth: number
  className?: string
}

/**
 * 画板图标的组件类型。
 *
 * 与 lucide 的 `LucideIcon` 不兼容：这里的参数必填，也不接收任意 SVG 属性
 * （`aria-hidden` 由 `Glyph` 内部固定）。
 */
export type GlyphIcon = (props: IconProps) => ReactNode

function Glyph({ size, strokeWidth, className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  )
}

/** 对勾。 */
export function CheckIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="m5 12 5 5L20 7" />
    </Glyph>
  )
}

/** 存疑三角：琥珀色只表示存疑 / 需要处理。 */
export function WarnIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M12 4 2.5 20h19z" />
      <path d="M12 10v4M12 17h.01" />
    </Glyph>
  )
}

/** 放大镜（「在找…」）。 */
export function SearchIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </Glyph>
  )
}

/** 地球线框（公开网络）。 */
export function GlobeIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </Glyph>
  )
}

/** 文件夹（你的资料）。 */
export function FolderIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M4 4h6l2 2h8v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" />
    </Glyph>
  )
}

/** 向下的箭头：右侧收起时 rotate-180。 */
export function ChevronDownIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="m6 9 6 6 6-6" />
    </Glyph>
  )
}

/** 向右的箭头（「上次研究已保存」）。 */
export function ArrowRightIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </Glyph>
  )
}

/** 发送：向上的箭头。画板的 path（两翼落在 5.5,11.5；lucide 的 ArrowUp 落在 5,12）。 */
export function SendIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" />
    </Glyph>
  )
}

/** 深度检索：层叠的三层卡片。 */
export function LayersIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M4 7.5 12 3l8 4.5-8 4.5z" />
      <path d="m4 12 8 4.5 8-4.5M4 16.5 12 21l8-4.5" />
    </Glyph>
  )
}

/** 对照矩阵：带分割线的表格。 */
export function TableIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 10h18M9 4v16M15 4v16" />
    </Glyph>
  )
}

/** 结论摘要：三行递减的横线。 */
export function ListIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M5 6h14M5 12h10M5 18h7" />
    </Glyph>
  )
}
