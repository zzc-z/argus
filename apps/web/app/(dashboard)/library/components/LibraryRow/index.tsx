'use client'

import { AnimatePresence, m } from 'motion/react'
import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useTranslations } from 'use-intl'

import type { SourceStatusV } from '@/lib/api/sources'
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

const NS = 'library.row'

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
  /** 在当前页的序号（0 起），决定入场错开的延迟。 */
  index: number
  /** 是否被勾选。 */
  checked: boolean
  /** 被 `?source=` 定位到：展开、滚到眼前、聚焦展开按钮、短暂高亮。 */
  focused?: boolean
  /** 定位命中的版本 id（可能是归档旧版），交给版本面板高亮。 */
  focusVersionId?: number
  /** 勾选切换。 */
  onToggleCheck: (groupKey: string) => void
  /** 切换生效版。 */
  onActivate: (sourceId: number) => void
  /** 上传新版本。 */
  onUploadVersion: (sourceId: number, file: File) => void
  /** 打开某个版本的预览。 */
  onPreview: (sourceId: number) => void
}

const GRID_COLUMNS = 'grid-cols-[26px_30px_minmax(0,1fr)_260px_140px_64px_30px]'

const CHIP = 'rounded-pill bg-muted px-[7px] leading-[19px] text-control'

/** 入场错开：只有前 6 行依次出现（间隔约 50ms，设计规范），其余与第 6 行同时。 */
const STAGGER_STEP = 0.05
const STAGGER_MAX_INDEX = 5

/** 定位后高亮持续多久（毫秒）。 */
const HIGHLIGHT_MS = 2000

export function LibraryRow({
  group,
  index,
  checked,
  focused = false,
  focusVersionId,
  onToggleCheck,
  onActivate,
  onUploadVersion,
  onPreview,
}: LibraryRowProps) {
  const t = useTranslations('library')
  const [expanded, setExpanded] = useState(focused)
  const [highlightDone, setHighlightDone] = useState(false)
  // 行已经挂载后才被定位到（同页内参数变化）：初始值管不到，要在 focused 变真时补展开。
  // 用「渲染期比较上一次的 prop」而不是 effect，避免 set-state-in-effect。
  const [prevFocused, setPrevFocused] = useState(focused)
  if (focused !== prevFocused) {
    setPrevFocused(focused)
    if (focused) {
      setExpanded(true)
      setHighlightDone(false)
    }
  }
  const rowRef = useRef<HTMLLIElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const status = groupStatus(group)
  const { primary } = group
  const toggle = () => setExpanded((v) => !v)
  const rowTone = toneOf(checked, focused && !highlightDone)
  const updatedAt = formatRelativeTime(groupUpdatedAt(group))

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    if (focused) {
      // 系统要求减少动态效果时不要平滑滚动。
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      rowRef.current?.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' })
      // preventScroll：滚动已经由上面那一步管了，聚焦不要再抢一次。
      toggleRef.current?.focus({ preventScroll: true })
      timer = setTimeout(() => setHighlightDone(true), HIGHLIGHT_MS)
    }
    return () => clearTimeout(timer)
  }, [focused])

  return (
    <m.li
      ref={rowRef}
      variants={enterVariants}
      initial="hidden"
      animate="visible"
      transition={{ delay: STAGGER_STEP * (1 + Math.min(index, STAGGER_MAX_INDEX)) }}
      // scroll-mt：让出吸顶工具栏，定位滚动后行不会被它盖住。
      className="scroll-mt-[calc(var(--spacing-toolbar)+0.75rem)] border-t-[0.5px] border-divider first:border-t-0"
    >
      <div
        className={`group/row grid ${GRID_COLUMNS} items-center gap-x-2.5 rounded-row px-2.5 py-[11px] transition-colors duration-[120ms] ${rowTone}`}
      >
        <RowCheckbox
          checked={checked}
          label={t('row.select', { title: primary.title })}
          onToggle={() => onToggleCheck(group.key)}
        />

        <LibraryFileIcon source={primary} />

        <RowTitle
          group={group}
          status={status}
          onToggleVersions={toggle}
          onPreview={() => onPreview(primary.id)}
        />

        <CitationCell group={group} status={status} onOpen={toggle} />

        <LibraryStatus status={status} stage={processingVersion(group)?.status} />

        <span className="whitespace-nowrap text-[12.5px] text-body-tertiary">
          {t(`relativeTime.${updatedAt.key}`, { count: updatedAt.count })}
        </span>

        <button
          ref={toggleRef}
          type="button"
          aria-label={t('row.expandVersions')}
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
                highlightVersionId={focusVersionId}
                onPreview={onPreview}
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

/** 行底色：勾选色优先于定位高亮；都没有时才是悬停色。 */
function toneOf(checked: boolean, highlighted: boolean): string {
  if (checked) return 'bg-selected'
  if (highlighted) return 'bg-evidence-tint'
  return 'hover:bg-subtle'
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

/** 不能预览的状态 → 禁用「预览」时给用户看的原因（字典 `library.row.previewBlocked.<key>`）。已建好索引的状态不在表里。 */
const PREVIEW_BLOCKED: Partial<Record<SourceStatusV, 'processing' | 'failed'>> = {
  pending: 'processing',
  parsing: 'processing',
  chunking: 'processing',
  embedding: 'processing',
  failed: 'failed',
}

/** 名称 + 版本徽章；下面一行是来源说明、「拆成 N 段」、版本数、失败原因。 */
function RowTitle({
  group,
  status,
  onToggleVersions,
  onPreview,
}: {
  group: SourceGroup
  status: RowStatus
  onToggleVersions: () => void
  onPreview: () => void
}) {
  const t = useTranslations(NS)
  const { primary } = group
  const reasonId = useId()
  // 预览看的是代表（生效）版本：它没建好索引就没有可看的正文。
  const previewBlockedKey = PREVIEW_BLOCKED[primary.status]
  const previewBlocked = previewBlockedKey ? t(`previewBlocked.${previewBlockedKey}`) : null
  const versionCount = group.versions.length
  // 后端 `error_message` 只在 `failed` 时有值。设计稿那句「有 [N] 段没能建立索引」
  // 的数字后端没有，只显示后端给的原因原文。
  const failureReason = group.versions.find((v) => v.status === 'failed')?.error_message ?? null

  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2">
        <span className="min-w-0 truncate text-[14px] font-semibold">{primary.title}</span>
        <VersionPill group={group} onToggle={onToggleVersions} />
        <button
          type="button"
          onClick={onPreview}
          disabled={previewBlocked !== null}
          aria-describedby={previewBlocked ? reasonId : undefined}
          className={`h-5 shrink-0 rounded-pill bg-muted px-2 text-[12px] font-medium text-control disabled:cursor-not-allowed disabled:text-body-tertiary ${FOCUS_RING}`}
        >
          {t('preview')}
        </button>
      </div>
      <div className="mt-1 flex items-center gap-2 text-[12.5px] text-body-secondary">
        {previewBlocked ? (
          <span id={reasonId} className="whitespace-nowrap text-body-tertiary">
            {previewBlocked}
          </span>
        ) : null}
        <span className="min-w-0 truncate">
          {primary.url ? t('fromUrl', { url: primary.url }) : t('uploadedFile')}
        </span>
        {status === 'processing' ? (
          <span className="whitespace-nowrap">{t('citableWhenDone')}</span>
        ) : null}
        {primary.chunk_count > 0 ? (
          <span className={`whitespace-nowrap ${CHIP}`}>{t('chunks', { count: primary.chunk_count })}</span>
        ) : null}
        {versionCount > 1 ? (
          <span className={`whitespace-nowrap ${CHIP}`}>{t('versions', { count: versionCount })}</span>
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
  const t = useTranslations(NS)
  const { primary } = group
  const label = primary.is_active
    ? t('activeVersion', { version: primary.version_no })
    : `v${primary.version_no}`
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
  const t = useTranslations(NS)
  const count = group.primary.citation_count

  if (status === 'processing') {
    return <span className="text-[12.5px] text-body-tertiary">{t('citableAfterProcessing')}</span>
  }

  if (count === 0) {
    return <span className="text-[12.5px] text-body-tertiary">{t('notCited')}</span>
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
        <span className="truncate">{t('citedBy', { count })}</span>
      </button>
    </div>
  )
}
