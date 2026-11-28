'use client'

import { SourceIcon, type SourceIconProps } from '@/components/argus/SourceIcon'
import type { ReferenceV } from '@/lib/api/sse'

/**
 * 引用角标悬停时弹出的来源卡。
 *
 * 视觉规格来自设计稿 `docs/design/handoff/screens/research/MacV3.dc.html`：
 * 356px 宽的玻璃卡，上下结构是「来源行 / 标题 / 带绿色左线的原文 / 打开原文」。
 *
 * ## 为什么原文要真的拉
 *
 * 角标本身带 120 字的 `excerpt`（后端截断），但设计稿的卡里那句带绿线的
 * 引文是**完整的原文片段**。用户点角标是为了核对「这句话到底有没有出处」
 * ——截断的 120 字够不着结论。所以原文由页面按 `chunk_id` 拉，
 * 拉不到时退回 excerpt 并说明。
 */

export interface SourcePopoverProps {
  /** 引用条目。 */
  citation: ReferenceV
  /** 正在拉原文。 */
  loading?: boolean
  /** 拉到的原文正文。没有时退回 excerpt。 */
  body?: string
  /** 拉原文失败的原因。 */
  error?: string
  /** 打开原文的链接。空 = 不显示这一行。 */
  href?: string
}

export function SourcePopover({ citation, loading, body, error, href }: SourcePopoverProps) {
  const quote = body ?? citation.excerpt
  const version = citation.version_label ? ` · ${citation.version_label}` : ''

  return (
    <span
      role="tooltip"
      className="block w-[356px] box-border rounded-[14px] bg-glass p-3.5 pb-3 text-left text-[13px] leading-5 whitespace-normal text-title shadow-popover"
    >
      <span className="flex items-center gap-2 text-[12px] text-body-secondary">
        <SourceIcon kind={sourceKindOf(citation)} size={20} />
        <span className="truncate">{hostOf(citation)}</span>
        <span className="ml-auto shrink-0 rounded-[6px] bg-evidence-tint px-[7px] text-[12px] leading-5 text-evidence-text">
          {isPublic(citation) ? '公开网络' : '你的资料'}
        </span>
      </span>

      <span className="mt-2 block text-[14px] font-semibold">
        {citation.title}
        {version}
      </span>

      <span className="mt-1.5 block border-l-2 border-evidence pl-2.5 text-body-secondary">
        {loading ? '正在取回原文…' : quote}
      </span>

      {error ? <span className="mt-1.5 block text-[12px] text-caution">{error}</span> : null}

      <span className="mt-2.5 flex items-center justify-between text-[12px] text-body-tertiary">
        <span>{citation.page != null ? `第 ${citation.page} 页` : citation.recall}</span>
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer noopener"
            className="text-title no-underline hover:underline"
          >
            打开原文 ↗
          </a>
        ) : null}
      </span>
    </span>
  )
}

/** 公开来源（联网搜索）没有用户资料那样的文件类型。 */
function isPublic(citation: ReferenceV): boolean {
  const { url } = citation
  return url != null && url !== ''
}

/** 来源站点。公开来源取 URL 的 host，私有资料没有 URL。 */
function hostOf(citation: ReferenceV): string {
  const { url } = citation
  if (!url) return '你的资料'
  return hostOfUrl(url) || url
}

/** 从 URL 里取 host。取不到就返回空串。 */
function hostOfUrl(url: string): string {
  try {
    const { host } = new URL(url)
    return host
  } catch {
    return ''
  }
}

/**
 * 来源图标类型。
 *
 * 设计稿画的是「GitHub 方块 G / 玫红 Q / 灰球网页」。后端的引用表不带
 * 来源站点字段，只有 `recall`（召回方式）与 `url`。所以这里按 URL 的 host
 * 认品牌：github.com → github，qdrant.tech → qdrant，其余按网页。
 *
 * 用户上传的资料没有 URL（那是文件不是链接），此时没有可认的品牌——
 * 引用表也不带文件类型字段，所以统一画成中性灰球，不猜。
 */
function sourceKindOf(citation: ReferenceV): SourceIconProps['kind'] {
  const { url } = citation
  if (!url) return 'web'
  return BRAND_OF[brandOf(url)] ?? 'web'
}

/** host 关键词 → 图标品牌。查表而不是一串 if。 */
const BRAND_OF: Record<string, NonNullable<SourceIconProps['kind']>> = {
  github: 'github',
  qdrant: 'qdrant',
}

/** 已知的品牌关键词。Set 供 includes 用——每次渲染都调，用数组会每次扫一遍。 */
const BRANDS = new Set(Object.keys(BRAND_OF))

/** 从 URL 的 host 里认出已知品牌。认不出返回空串。 */
function brandOf(url: string): string {
  const host = hostOfUrl(url)
  for (const brand of BRANDS) {
    if (host.includes(brand)) return brand
  }
  return ''
}
