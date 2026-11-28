'use client'

import { Globe } from 'lucide-react'

import type { SourceV } from '@/lib/api/sources'
import { fileMeta } from '../../lib/libraryTypes'

/**
 * 资料的文件图标。
 *
 * 设计稿的规矩（design-spec.md §配色）：**文件类型色只出现在来源图标和
 * 文件图标上**。所以这里给文件类型上色，状态色（绿 / 琥珀）留给状态那一列。
 *
 * 两种形态：
 * - **网址导入** → 灰色圆形地球（设计稿的「网址导入」行）
 * - **文件** → 带色带的纸片，色带上写类型缩写（PDF / DOCX / MD / TXT / HTML）
 *
 * 形状用 div 画（圆角矩形 + 底部色带），不写内联 SVG——项目规矩是图标
 * 走 lucide-react / Material Symbols，不自定义 SVG 路径。
 */
export interface LibraryFileIconProps {
  source: SourceV
  /** 图标尺寸（px）。 */
  size?: number
}

export function LibraryFileIcon({ source, size = 22 }: LibraryFileIconProps) {
  // 网址建源的资料带 `url`；上传的 .html 文件不带。后端 `SourceCreate`
  // 只收 `url` 时才会填上它，所以这是区分「网址导入」与「网页存档」的
  // 唯一依据。
  if (source.url) {
    return (
      <span
        aria-hidden="true"
        className="flex shrink-0 items-center justify-center rounded-full bg-file-url text-body-secondary shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.12)]"
        style={{ width: size, height: size }}
      >
        <Globe size={Math.round(size * 0.55)} strokeWidth={2} />
      </span>
    )
  }

  const meta = fileMeta(source)
  const bandHeight = Math.round(size * 0.31)

  return (
    <span
      aria-hidden="true"
      className="relative flex shrink-0 flex-col justify-end overflow-hidden rounded-[3px] border border-hairline bg-surface"
      style={{ width: size, height: Math.round(size * 1.18) }}
    >
      <span
        className={`block w-full ${meta.colorClass}`}
        style={{ height: bandHeight }}
      />
      <span
        className="absolute inset-x-0 text-center font-bold leading-none text-white"
        style={{ bottom: Math.round(bandHeight * 0.22), fontSize: Math.round(bandHeight * 0.62) }}
      >
        {meta.label}
      </span>
    </span>
  )
}
