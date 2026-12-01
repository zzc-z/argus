import { useTranslations } from 'use-intl'

import type { SourceV } from '@/lib/api/sources'
import { GlobeIcon } from '../LibraryIcons'
import { fileMeta, type FileMeta } from '../../lib/libraryTypes'

/**
 * 资料的文件图标。
 *
 * 设计稿规矩：**文件类型色只出现在来源图标和文件图标上**。
 * - 文件 → 带色带的纸张形状（22×26 viewBox，路径与画板同形）
 * - 网址导入 → 灰色圆形地球
 *
 * 纸张三色（#FFFFFF / #CDD2D9 / #F1F2F5）是设计稿里两套主题共用的常量
 * （「文件图标保持原色」），tokens 里没有对应变量，所以写在 SVG 属性里。
 */
const PAPER_FILL = '#FFFFFF'
const PAPER_EDGE = '#CDD2D9'
const PAPER_FOLD = '#F1F2F5'

export interface FilePaperProps {
  /** 色带文字。 */
  label: string
  /** 色带 fill 类名（`fill-file-*`）。 */
  fillClass: string
  /** 渲染宽度（px）；高度按 22:26 推出。 */
  width: number
  /** 读屏标签；不给则当装饰处理。 */
  ariaLabel?: string
  /** 画纸右上折角（行内图标有，步骤卡里的小图标没有）。 */
  fold?: boolean
  className?: string
}

/** 带色带的纸张。画板里 DOCX / HTML 字号 5.4，其余 6.2。 */
export function FilePaper({
  label,
  fillClass,
  width,
  ariaLabel,
  fold = true,
  className,
}: FilePaperProps) {
  const long = label.length >= 4
  const a11y = ariaLabel ? { role: 'img', 'aria-label': ariaLabel } : { 'aria-hidden': true }

  return (
    <svg
      width={width}
      height={Math.round((width * 26) / 22)}
      viewBox="0 0 22 26"
      className={`shrink-0 font-ui ${className ?? ''}`}
      {...a11y}
    >
      <path
        d="M3 .5h11.2L21.5 7.8V23A2.5 2.5 0 0 1 19 25.5H3A2.5 2.5 0 0 1 .5 23V3A2.5 2.5 0 0 1 3 .5z"
        fill={PAPER_FILL}
        stroke={PAPER_EDGE}
      />
      {fold ? (
        <path d="M14 .8v5a2 2 0 0 0 2 2h5.2" fill={PAPER_FOLD} stroke={PAPER_EDGE} />
      ) : null}
      <rect x="2.5" y="13.5" width="17" height="8" rx="2" className={fillClass} />
      {fold ? (
        <text
          x="11"
          y={long ? 19.5 : 19.7}
          textAnchor="middle"
          fontSize={long ? 5.4 : 6.2}
          fontWeight={700}
          fill="#FFFFFF"
        >
          {label}
        </text>
      ) : null}
    </svg>
  )
}

/** 灰色圆形地球（网址导入）。 */
export function UrlGlobe({
  size = 24,
  iconSize = 14,
  ariaLabel,
}: {
  size?: number
  iconSize?: number
  ariaLabel?: string
}) {
  const a11y = ariaLabel ? { role: 'img', 'aria-label': ariaLabel } : { 'aria-hidden': true }
  return (
    <span
      {...a11y}
      className="flex shrink-0 items-center justify-center rounded-full bg-file-url text-body-secondary shadow-[inset_0_0_0_0.5px_color-mix(in_srgb,var(--text-title)_12%,transparent)]"
      style={{ width: size, height: size }}
    >
      <GlobeIcon size={iconSize} />
    </span>
  )
}

export interface LibraryFileIconProps {
  source: SourceV
  /** 地球的外径（px），列表行 24、队列行 24。 */
  globeSize?: number
  /** 地球里图标的尺寸（px），列表行 14、队列行 13。 */
  globeIconSize?: number
}

export function LibraryFileIcon({
  source,
  globeSize = 24,
  globeIconSize = 14,
}: LibraryFileIconProps) {
  const t = useTranslations('library.fileType')
  // 网址建源的资料带 `url`；上传的 .html 文件不带。后端 `SourceCreate`
  // 只收 `url` 时才会填上它，所以这是区分「网址导入」与「网页存档」的唯一依据。
  if (source.url) {
    return <UrlGlobe size={globeSize} iconSize={globeIconSize} ariaLabel={t('url')} />
  }

  const meta: FileMeta = fileMeta(source)
  return <FilePaper label={meta.label} fillClass={meta.fillClass} width={22} ariaLabel={t(meta.ariaKey)} />
}
