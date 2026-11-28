import type { ReactNode } from 'react'

/**
 * 资料库用到的、与 lucide 形状不一致的图标。path 逐字取自设计稿
 * `screens/library/*.dc.html` 的内联 SVG（viewBox 24，描边 currentColor）。
 *
 * 与设计稿同形的（ChevronDown / ChevronsUpDown / ChevronLeft / ChevronRight / X）
 * 直接用 lucide-react，不在这里重画。
 */
export interface IconProps {
  size?: number
  strokeWidth?: number
  className?: string
}

function Svg({
  size = 14,
  strokeWidth = 2,
  className,
  children,
}: IconProps & { children: ReactNode }) {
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

/** 对勾：`m5 12 5 5L20 7`（lucide 的 Check 路径不同）。 */
export function CheckIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m5 12 5 5L20 7" />
    </Svg>
  )
}

/** 告警三角。 */
export function WarnIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 4 2.5 20h19z" />
      <path d="M12 10v4M12 17h.01" />
    </Svg>
  )
}

/** 上传：向上箭头 + 托盘。 */
export function UploadIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 15V4M7.5 8.5 12 4l4.5 4.5" />
      <path d="M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
    </Svg>
  )
}

/** 链环（网址导入）。 */
export function LinkIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
      <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
    </Svg>
  )
}

/** 地球（网址导入的文件图标）。 */
export function GlobeIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </Svg>
  )
}

/** 一页报告（引用它的研究）。 */
export function ReportIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6 3h9l3 3v15H6z" />
      <path d="M9 11h6M9 15h4" />
    </Svg>
  )
}

/** 圆圈叹号（说明性提示）。 */
export function InfoIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </Svg>
  )
}

/** 垃圾桶。 */
export function TrashIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
    </Svg>
  )
}
