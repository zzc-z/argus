'use client'

import { IconSpan } from '@/components/common/IconSpan'

/**
 * 来源图标。
 *
 * 设计稿的规矩（docs/design/handoff/docs/design-spec.md §资料库）：
 * **文件类型色只出现在来源图标和文件图标上**，进度卡和资料库用同一套。
 *
 * | 类型      | 色带     |
 * | --------- | -------- |
 * | PDF       | #D9443B  |
 * | DOCX      | #2F63D6  |
 * | MD        | #3A3F48  |
 * | TXT       | #7D848F  |
 * | 网页存档  | #E07B24  |
 * | 网址导入  | 灰球 #EEF1F5 |
 *
 * GitHub 来源是石墨方块（#24292F），Qdrant 是玫红（#D9466F），
 * 普通网页是灰球。
 *
 * 这里是**图标不是色块**——设计稿画的是带色带的纸张形状，这里用
 * Material Symbols 的对应图标 + 类型色底，形状简化但语义与配色一致。
 */

/** 资料类型 → 设计 token 里的色带类名。 */
const SOURCE_TYPE_COLOR: Record<string, string> = {
  pdf: 'bg-file-pdf',
  docx: 'bg-file-docx',
  md: 'bg-file-md',
  txt: 'bg-file-txt',
  html: 'bg-file-html',
  web: 'bg-file-html',
}

export interface SourceIconProps {
  /** 资料类型（后端的 source_type：pdf / docx / text / html / web）。 */
  sourceType?: string
  /** 来源站点：github / qdrant / 网页。 */
  kind?: 'github' | 'qdrant' | 'web'
  /** 图标尺寸（px）。 */
  size?: number
}

export function SourceIcon({ sourceType, kind, size = 18 }: SourceIconProps) {
  const box = { width: size, height: size }

  if (kind === 'github') {
    return (
      <span
        aria-hidden="true"
        className="flex items-center justify-center rounded-[5px] bg-source-github text-[11px] font-semibold text-white"
        style={box}
      >
        G
      </span>
    )
  }

  if (kind === 'qdrant') {
    return (
      <span
        aria-hidden="true"
        className="flex items-center justify-center rounded-[5px] bg-source-qdrant text-[11px] font-semibold text-white"
        style={box}
      >
        Q
      </span>
    )
  }

  if (kind === 'web') {
    return (
      <span
        aria-hidden="true"
        className="flex items-center justify-center rounded-[5px] bg-file-url text-body-secondary"
        style={box}
      >
        <IconSpan name="language" size={size >= 18 ? 13 : 14} />
      </span>
    )
  }

  const color = SOURCE_TYPE_COLOR[sourceType ?? ''] ?? 'bg-file-txt'

  return (
    <span
      aria-hidden="true"
      className={`flex items-center justify-center rounded-[5px] ${color} text-white`}
      style={box}
    >
      <IconSpan name={sourceType === 'pdf' ? 'picture_as_pdf' : 'description'} size={14} />
    </span>
  )
}
