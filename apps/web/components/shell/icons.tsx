import type { ReactNode } from 'react'

/**
 * 侧边栏与研究空间共用的画板图标（viewBox 24，描边 `currentColor`）。
 * path 取自新模块设计稿（`docs/design/proposals/`），与 lucide 的同名图标形状不同。
 */

/** 资料库的圆柱。只给 path：侧边栏有自己的图标外壳。 */
export function DatabasePaths() {
  return (
    <>
      <ellipse cx="12" cy="6" rx="7" ry="3" />
      <path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6" />
    </>
  )
}

export function DatabaseGlyph() {
  return (
    <Glyph>
      <DatabasePaths />
    </Glyph>
  )
}

/** 一页研究。 */
export function DocumentGlyph() {
  return (
    <Glyph>
      <path d="M6 3h9l3 3v15H6z" />
      <path d="M9 10h6M9 14h6" />
    </Glyph>
  )
}

function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}
