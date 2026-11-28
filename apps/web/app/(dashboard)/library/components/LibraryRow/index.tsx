'use client'

import { AnimatePresence, m } from 'motion/react'
import { useState } from 'react'
import { ChevronDown } from 'lucide-react'

import { DURATION, EASE, collapseVariants, enterVariants } from '@/lib/motion'
import { LibraryFileIcon } from '../LibraryFileIcon'
import { CheckIcon, ReportIcon } from '../LibraryIcons'
import { LibraryStatus } from '../LibraryStatus'
import { LibraryVersionPanel } from '../LibraryVersionPanel'
import {
  formatRelativeTime,
  groupStatus,
  groupUpdatedAt,
  processingVersion,
  type RowStatus,
  type SourceGroup,
} from '../../lib/libraryTypes'
import { CHIP_RING_SHADOW, FOCUS_RING } from '../../lib/styles'

/**
 * 资料库的一行（设计稿 `LibList.dc.html`）。
 *
 * 七列网格：勾选 / 文件图标 / 名称与说明 / 被引用 / 状态 / 最近更新 / 展开箭头。
 * 展开后是版本清单与引用它的研究。展开收起 0.24 秒（设计规范允许的操作反馈动效）。
 *
 * 勾选框平时隐藏，悬停、键盘聚焦、已勾选、或列表里已有勾选（`ul` 上的
 * `data-selecting`）时显示——与画板的 `.lib-check` / `.sel` 规则一致。
 */
export interface LibraryRowProps {
  group: SourceGroup
  /** 是否被勾选。 */
  checked: boolean
  /** 勾选切换。 */
  onToggleCheck: (groupKey: string) => void
  /** 切换生效版。 */
  onActivate: (sourceId: number) => void
  /** 上传新版本。 */
  onUploadVersion: (sourceId: number, file: File) => void
}

const GRID_COLUMNS = 'grid-cols-[26px_30px_minmax(0,1fr)_260px_140px_64px_30px]'

const CHIP = 'rounded-pill bg-muted px-[7px] leading-[19px] text-control'

export function LibraryRow({
  group,
  checked,
  onToggleCheck,
  onActivate,
  onUploadVersion,
}: LibraryRowProps) {
  const [expanded, setExpanded] = useState(false)
  const status = groupStatus(group)
  const { primary } = group
  const toggle = () => setExpanded((v) => !v)

  return (
    <m.li
      variants={enterVariants}
      className="border-t-[0.5px] border-divider first:border-t-0"
    >
      <div
        className={`group/row grid ${GRID_COLUMNS} items-center gap-x-2.5 rounded-row px-2.5 py-[11px] transition-colors duration-[120ms] ${
          checked ? 'bg-selected' : 'hover:bg-subtle'
        }`}
      >
        <RowCheckbox
          checked={checked}
          label={`选择 ${primary.title}`}
          onToggle={() => onToggleCheck(group.key)}
        />

        <LibraryFileIcon source={primary} />

        <RowTitle group={group} status={status} onToggleVersions={toggle} />

        <CitationCell group={group} status={status} onOpen={toggle} />

        <LibraryStatus status={status} stage={processingVersion(group)?.status} />

        <span className="whitespace-nowrap text-[12.5px] text-body-tertiary">
          {formatRelativeTime(groupUpdatedAt(group))}
        </span>

        <button
          type="button"
          aria-label="展开版本"
          aria-expanded={expanded}
          onClick={toggle}
          className={`flex h-7 w-7 items-center justify-center rounded-[8px] bg-transparent text-body-secondary ${FOCUS_RING}`}
        >
          <ChevronDown
            size={15}
            strokeWidth={2}
            aria-hidden="true"
            className={`transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      <AnimatePresence initial={false}>
        {expanded ? (
          <m.div
            key="fold"
            variants={collapseVariants}
            initial="collapsed"
            animate="expanded"
            exit="collapsed"
            transition={{ duration: DURATION.fold, ease: EASE }}
            className="overflow-hidden"
          >
            <div className="mr-2.5 mb-2.5 ml-[76px]">
              <LibraryVersionPanel
                group={group}
                onActivate={onActivate}
                onUploadVersion={onUploadVersion}
              />
            </div>
          </m.div>
        ) : null}
      </AnimatePresence>
    </m.li>
  )
}

/**
 * 行首勾选框：16px、圆角 5px；空框 1.5px 描边，勾选后石墨底 + 白勾。
 * 原生 checkbox 叠在最上层（透明）承接点击与键盘，视觉由旁边的 span 画。
 */
function RowCheckbox({
  checked,
  label,
  onToggle,
}: {
  checked: boolean
  label: string
  onToggle: () => void
}) {
  return (
    <span className="relative flex h-4 w-4 opacity-0 transition-opacity duration-[120ms] group-hover/row:opacity-100 group-data-[selecting=true]/list:opacity-100 has-checked:opacity-100 has-focus-visible:opacity-100">
      <input
        type="checkbox"
        checked={checked}
        aria-label={label}
        onChange={onToggle}
        className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer appearance-none opacity-0"
      />
      <span
        aria-hidden="true"
        className="h-4 w-4 rounded-cite border-[1.5px] border-strong bg-surface peer-checked:border-btn-primary peer-checked:bg-btn-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-evidence"
      />
      <CheckIcon
        size={10}
        strokeWidth={3.6}
        className="pointer-events-none absolute top-[3px] left-[3px] text-btn-primary-text opacity-0 peer-checked:opacity-100"
      />
    </span>
  )
}

/** 名称 + 版本徽章；下面一行是来源说明、「拆成 N 段」、版本数、失败原因。 */
function RowTitle({
  group,
  status,
  onToggleVersions,
}: {
  group: SourceGroup
  status: RowStatus
  onToggleVersions: () => void
}) {
  const { primary } = group
  const versionCount = group.versions.length
  // 后端 `error_message` 只在 `failed` 时有值。设计稿那句「有 [N] 段没能建立索引」
  // 的数字后端没有，只显示后端给的原因原文。
  const failureReason = group.versions.find((v) => v.status === 'failed')?.error_message ?? null

  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2">
        <span className="min-w-0 truncate text-[14px] font-semibold">{primary.title}</span>
        <VersionPill group={group} onToggle={onToggleVersions} />
      </div>
      <div className="mt-1 flex items-center gap-2 text-[12.5px] text-body-secondary">
        <span className="min-w-0 truncate">
          {primary.url ? `从网址导入 ${primary.url}` : '你上传的文件'}
        </span>
        {status === 'processing' ? (
          <span className="whitespace-nowrap">完成后研究就能引用它</span>
        ) : null}
        {primary.chunk_count > 0 ? (
          <span className={`whitespace-nowrap ${CHIP}`}>拆成 {primary.chunk_count} 段</span>
        ) : null}
        {versionCount > 1 ? (
          <span className={`whitespace-nowrap ${CHIP}`}>{versionCount} 个版本</span>
        ) : null}
        {failureReason ? <span className="truncate text-caution">{failureReason}</span> : null}
      </div>
    </div>
  )
}

/**
 * 版本徽章：生效版「vN 生效」（绿），否则「vN」（灰）。
 * 同一份资料有多个版本时它是展开按钮（带小箭头），否则只是标签。
 */
function VersionPill({ group, onToggle }: { group: SourceGroup; onToggle: () => void }) {
  const { primary } = group
  const label = primary.is_active ? `v${primary.version_no} 生效` : `v${primary.version_no}`
  const tone = primary.is_active
    ? 'bg-evidence-tint font-semibold text-evidence-text'
    : 'bg-muted font-medium text-control'

  if (group.versions.length > 1) {
    return (
      <button
        type="button"
        onClick={onToggle}
        className={`flex h-5 shrink-0 items-center gap-[3px] rounded-pill pr-1.5 pl-2 text-[12px] ${tone} ${FOCUS_RING}`}
      >
        {label}
        <ChevronDown size={10} strokeWidth={2.6} aria-hidden="true" />
      </button>
    )
  }

  return (
    <span className={`shrink-0 rounded-pill px-2 text-[12px] leading-5 ${tone}`}>{label}</span>
  )
}

/**
 * 「被哪些研究引用」那一格。
 *
 * 后端列表只给 `citation_count`（按报告去重），不给研究标题；设计稿画的是
 * 「第一篇研究标题 + +N」。所以这里画同形的胶囊但文字是「被 N 份研究引用」，
 * 点它展开看具体是哪几篇（`/citations` 端点给标题）。
 */
function CitationCell({
  group,
  status,
  onOpen,
}: {
  group: SourceGroup
  status: RowStatus
  onOpen: () => void
}) {
  const count = group.primary.citation_count

  if (status === 'processing') {
    return <span className="text-[12.5px] text-body-tertiary">处理完才能被引用</span>
  }

  if (count === 0) {
    return <span className="text-[12.5px] text-body-tertiary">还没被引用</span>
  }

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <button
        type="button"
        onClick={onOpen}
        className={`inline-flex h-[26px] min-w-0 items-center gap-1.5 rounded-pill bg-surface pr-[9px] pl-1 text-[12.5px] text-title transition-colors hover:bg-subtle ${CHIP_RING_SHADOW} ${FOCUS_RING}`}
      >
        <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-cite bg-evidence">
          <ReportIcon size={10} strokeWidth={2.4} className="text-white" />
        </span>
        <span className="truncate">被 {count} 份研究引用</span>
      </button>
    </div>
  )
}
