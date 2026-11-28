'use client'

import { AnimatePresence, m } from 'motion/react'
import { useState } from 'react'
import { ChevronDown, FileText } from 'lucide-react'

import { DURATION, EASE, collapseVariants, enterVariants } from '@/lib/motion'
import { LibraryFileIcon } from '../LibraryFileIcon'
import { LibraryStatus } from '../LibraryStatus'
import { LibraryVersionPanel } from '../LibraryVersionPanel'
import {
  formatRelativeTime,
  groupStatus,
  groupUpdatedAt,
  type SourceGroup,
} from '../../lib/libraryTypes'

/**
 * 资料库的一行。
 *
 * 设计稿 `LibList.dc.html`：文件图标、文件名、版本徽章、状态、被哪些研究
 * 引用、最近更新、展开箭头。展开后是版本清单与引用它的研究。
 *
 * 展开/收起用 `m` + `collapseVariants`（0.24 秒）——设计规范只允许入场与
 * 操作反馈两类动效，展开收起属于后者。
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
  const versionCount = group.versions.length
  // 失败原因。后端 `error_message` 只在 `status === 'failed'` 时有值——
  // 不编原因，只把后端给的原文显示出来（设计稿那行「有 N 段没能建立索引」
  // 的具体数字后端没有，所以只显示原因文字）。
  const failedVersion = group.versions.find((v) => v.status === 'failed')
  const failureReason = failedVersion?.error_message ?? null

  return (
    <li className="rounded-[10px]">
      <div
        className={`grid items-center gap-2.5 rounded-[10px] px-2.5 py-2.5 transition-colors ${
          checked ? 'bg-selected' : 'hover:bg-subtle'
        }`}
        style={{
          gridTemplateColumns: '26px 30px minmax(0, 1fr) 260px 140px 64px 30px',
        }}
      >
        <CheckBox
          checked={checked}
          label={`选择 ${primary.title}`}
          onToggle={() => onToggleCheck(group.key)}
        />

        <LibraryFileIcon source={primary} />

        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="overflow-hidden text-ellipsis whitespace-nowrap text-[14px] font-semibold">
              {primary.title}
            </span>
            <VersionPill group={group} />
          </div>
          <div className="mt-1 flex items-center gap-2 text-[12.5px] text-body-secondary">
            {primary.url ? (
              <span className="overflow-hidden text-ellipsis whitespace-nowrap">
                从网址导入
              </span>
            ) : (
              <span>你上传的文件</span>
            )}
            {primary.chunk_count > 0 ? (
              <span className="rounded-pill bg-muted px-2 leading-[19px] text-body">
                拆成 {primary.chunk_count} 段
              </span>
            ) : null}
            {versionCount > 1 ? (
              <span className="rounded-pill bg-muted px-2 leading-[19px] text-body">
                {versionCount} 个版本
              </span>
            ) : null}
            {failureReason ? (
              <span className="text-caution">{failureReason}</span>
            ) : null}
          </div>
        </div>

        <CitationCell group={group} />

        <LibraryStatus status={status} stage={primary.status} />

        <span className="text-[12.5px] text-body-tertiary">
          {formatRelativeTime(groupUpdatedAt(group))}
        </span>

        <button
          type="button"
          aria-label="展开版本"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="flex h-7 w-[30px] items-center justify-center rounded-[8px] bg-transparent text-body-secondary"
        >
          <ChevronDown
            size={15}
            strokeWidth={2}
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
            <m.div
              variants={enterVariants}
              initial="hidden"
              animate="visible"
              className="mx-2.5 mb-2.5 ml-[76px]"
            >
              <LibraryVersionPanel
                group={group}
                onActivate={onActivate}
                onUploadVersion={onUploadVersion}
              />
            </m.div>
          </m.div>
        ) : null}
      </AnimatePresence>
    </li>
  )
}

/**
 * 行首的勾选框。
 *
 * 设计稿里它平时是**隐藏**的（悬停才出现），勾选后才常驻。这里做成
 * 常驻可见——批量选择是这一版的核心交互，藏起来会让用户找不到入口。
 */
function CheckBox({
  checked,
  label,
  onToggle,
}: {
  checked: boolean
  label: string
  onToggle: () => void
}) {
  return (
    <input
      type="checkbox"
      checked={checked}
      aria-label={label}
      onChange={onToggle}
      className="h-4 w-4 shrink-0 cursor-pointer appearance-none rounded-[5px] border-[1.5px] border-strong bg-surface checked:border-title checked:bg-title"
    />
  )
}

/** 版本徽章。生效版显示「vN 生效」，否则只显示「vN」。 */
function VersionPill({ group }: { group: SourceGroup }) {
  const { primary } = group
  const versionCount = group.versions.length

  // 未归组的资料只有一个版本，也没有版本号可言——不挂徽章。
  if (versionCount <= 1 && primary.version_no <= 1) {
    return null
  }

  if (primary.is_active) {
    return (
      <span className="flex h-5 shrink-0 items-center gap-1 rounded-pill bg-evidence-tint pl-2 pr-1.5 text-[12px] font-semibold text-evidence-text">
        v{primary.version_no} 生效
        <ChevronDown size={10} strokeWidth={2.6} />
      </span>
    )
  }

  return (
    <span className="flex h-5 shrink-0 items-center rounded-pill bg-muted px-2 text-[12px] font-medium text-body">
      v{primary.version_no}
    </span>
  )
}

/**
 * 「被哪些研究引用」那一格。
 *
 * 后端的 `citation_count` 是**报告数**（按报告去重），设计稿画的是研究
 * 标题胶囊。列表接口不返回报告标题，所以这里只显示数量——具体是哪几篇
 * 展开后看（`/citations` 端点给标题）。
 */
function CitationCell({ group }: { group: SourceGroup }) {
  const count = group.primary.citation_count

  if (count === 0) {
    return <span className="text-[12.5px] text-body-tertiary">还没被引用</span>
  }

  return (
    <div className="flex items-center gap-1.5">
      <span className="inline-flex h-[26px] min-w-0 items-center gap-1.5 rounded-pill bg-surface px-2.5 pl-1 text-[12.5px] text-title shadow-[0_0_0_0.5px_rgb(0_0_0/0.12)]">
        <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] bg-evidence">
          <FileText size={10} strokeWidth={2.4} className="text-white" />
        </span>
        <span className="overflow-hidden text-ellipsis whitespace-nowrap">
          被 {count} 份研究引用
        </span>
      </span>
    </div>
  )
}
