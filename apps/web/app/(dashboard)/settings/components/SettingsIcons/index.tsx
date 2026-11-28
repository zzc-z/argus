import type { ReactNode } from 'react'

/**
 * 设置页用到的图标。
 *
 * 路径逐个取自设计稿 `screens/settings/SettingsPage.dc.html` 里的内联 SVG，
 * 不用 lucide：lucide 里同名的图标（Eye / Check / Database / Globe /
 * ChevronsUpDown / TriangleAlert）形状都与画板不一样，「100% 还原」要求
 * 形状一致。颜色一律 `currentColor`，由调用方用 token 类给。
 */

interface GlyphProps {
  size: number
  className?: string
}

interface StrokeProps extends GlyphProps {
  strokeWidth: number
}

interface SvgProps extends StrokeProps {
  /** 设计稿里有的图标没写 linecap / linejoin（保持方头）。 */
  round?: boolean
  children: ReactNode
}

function Svg({ size, strokeWidth, className, round = true, children }: SvgProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap={round ? 'round' : undefined}
      strokeLinejoin={round ? 'round' : undefined}
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  )
}

/** 对勾（状态圆点里用）。 */
export function CheckGlyph(props: StrokeProps) {
  return (
    <Svg {...props}>
      <path d="m5 12 5 5L20 7" />
    </Svg>
  )
}

/** 琥珀三角（未配置 / 有告警）。 */
export function WarnGlyph(props: StrokeProps) {
  return (
    <Svg {...props}>
      <path d="M12 4 2.5 20h19z" />
      <path d="M12 10v4M12 17h.01" />
    </Svg>
  )
}

/** 睁眼：密钥当前被隐藏，点它显示。 */
export function EyeGlyph(props: GlyphProps) {
  return (
    <Svg {...props} strokeWidth={1.8}>
      <path d="M2.5 12C3.5 9.5 7 5 12 5s8.5 4.5 9.5 7c-1 2.5-4.5 7-9.5 7s-8.5-4.5-9.5-7z" />
      <circle cx="12" cy="12" r="3" />
    </Svg>
  )
}

/** 划掉的眼：密钥当前被显示（或已保存的掩码态，不能切换）。 */
export function EyeOffGlyph(props: GlyphProps) {
  return (
    <Svg {...props} strokeWidth={1.8}>
      <path d="M3 3l18 18" />
      <path d="M10.6 5.1A9.6 9.6 0 0 1 12 5c5 0 8.5 4.5 9.5 7a12.6 12.6 0 0 1-2.6 3.6M6.3 6.3C4.4 7.6 3.1 9.6 2.5 12c1 2.5 4.5 7 9.5 7 1.7 0 3.2-.5 4.5-1.3" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </Svg>
  )
}

/** 清空按钮：实心灰圆 + 白叉。圆的颜色由调用方用 `fill-*` 类给（见 ClearGlyph 的 className）。 */
export function ClearGlyph({ size, className }: GlyphProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <circle cx="12" cy="12" r="9" className="fill-strong" />
      <path
        d="M9 9l6 6M15 9l-6 6"
        stroke="white"
        strokeWidth={2}
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  )
}

/** 上下双箭头（模型框右侧）。 */
export function ChevronsGlyph(props: GlyphProps) {
  return (
    <Svg {...props} strokeWidth={2.2}>
      <path d="m7 10 5-5 5 5M7 14l5 5 5-5" />
    </Svg>
  )
}

/** 钥匙（共享密钥说明）。 */
export function KeyGlyph(props: GlyphProps) {
  return (
    <Svg {...props} strokeWidth={2}>
      <path d="M15 7a4 4 0 1 1-3.5 6L5 19.5V16h3v-3h2.5" />
    </Svg>
  )
}

/** 模型服务分组图标。 */
export function ModelGlyph(props: GlyphProps) {
  return (
    <Svg {...props} strokeWidth={1.8}>
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M6 18l2-2M16 8l2-2" />
      <circle cx="12" cy="12" r="3" />
    </Svg>
  )
}

/** 资料检索服务分组图标。 */
export function RetrievalGlyph(props: GlyphProps) {
  return (
    <Svg {...props} strokeWidth={1.8}>
      <ellipse cx="12" cy="6" rx="7" ry="3" />
      <path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6" />
      <path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" />
    </Svg>
  )
}

/** 联网搜索分组图标（画板里这一枚没写 linecap / linejoin）。 */
export function SearchGlyph(props: GlyphProps) {
  return (
    <Svg {...props} strokeWidth={1.8} round={false}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 0 1 0 21M12 3a14 14 0 0 0 0 21" />
    </Svg>
  )
}

/**
 * 「i」提示徽标：14px 空心圆 + 一个「i」。
 *
 * 画板里的「i」是 9.5px 的文字，低于全局 12px 字号门禁，所以用描线画出
 * 同样大小的「i」。圆环色取 `--border-strong`，「i」取 `currentColor`。
 */
export function InfoBadgeGlyph({ className }: { className?: string }) {
  return (
    <svg
      width={14}
      height={14}
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <circle cx="7" cy="7" r="6.5" className="stroke-strong" strokeWidth={1} />
      <path d="M7 6.2v3.4" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" />
      <circle cx="7" cy="4.4" r="0.85" fill="currentColor" />
    </svg>
  )
}
