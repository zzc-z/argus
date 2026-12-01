'use client'

import { ChevronsUpDown } from 'lucide-react'
import { useTranslations } from 'use-intl'

import { CheckIcon, WarnIcon } from '../LibraryIcons'

import {
  SORT_OPTIONS,
  STATUS_FILTERS,
  TYPE_FILTERS,
  type SortKey,
  type StatusFilter,
  type TypeFilterKey,
} from '../../lib/libraryTypes'
import { CONTROL_SHADOW, FOCUS_RING, SEGMENT_ACTIVE_SHADOW } from '../../lib/styles'

/**
 * 资料库的筛选行。
 *
 * 设计稿 `LibList.dc.html` 的筛选行：分段控件（全部 / 可引用 / 处理中 /
 * 需要处理）+ 类型选择器 + 最近更新选择器，右边一句「研究时会检索并引用
 * 这里的资料」。
 *
 * 分段控件**单选**（一次只看一种状态），两个选择器也是单选——
 * 设计稿画的就是下拉单选，不是多选。
 */
export interface LibraryFilterBarProps {
  status: StatusFilter
  type: TypeFilterKey
  sort: SortKey
  onStatusChange: (value: StatusFilter) => void
  onTypeChange: (value: TypeFilterKey) => void
  onSortChange: (value: SortKey) => void
}

export function LibraryFilterBar({
  status,
  type,
  sort,
  onStatusChange,
  onTypeChange,
  onSortChange,
}: LibraryFilterBarProps) {
  const t = useTranslations('library.filterBar')
  const typeOptions = TYPE_FILTERS.map((key) => ({ key, label: t(`type.${key}`) }))
  const sortOptions = SORT_OPTIONS.map((key) => ({ key, label: t(`sort.${key}`) }))

  return (
    <div className="flex items-center gap-2.5">
      <fieldset className="m-0 flex rounded-[9px] border-0 bg-muted p-0.5">
        <legend className="sr-only">{t('statusLegend')}</legend>
        {STATUS_FILTERS.map((key) => (
          <StatusSegment
            key={key}
            item={{ key, label: t(`status.${key}`) }}
            active={status === key}
            onSelect={onStatusChange}
          />
        ))}
      </fieldset>

      <Select
        label={t('typeLabel')}
        showLabel
        value={type}
        options={typeOptions}
        onChange={onTypeChange}
      />

      <Select label={t('sortLabel')} value={sort} options={sortOptions} onChange={onSortChange} />

      <span className="flex-1" />

      <span className="text-[12.5px] text-body-tertiary">
        {t('hint')}
      </span>
    </div>
  )
}

/** 分段控件里的一项。图标是状态不能只靠颜色的补充：可引用 = 绿勾圆，处理中 = 绿环，需要处理 = 琥珀三角。 */
function StatusSegment({
  item,
  active,
  onSelect,
}: {
  item: { key: StatusFilter; label: string }
  active: boolean
  onSelect: (value: StatusFilter) => void
}) {
  const tone = active
    ? `bg-surface font-medium text-title ${SEGMENT_ACTIVE_SHADOW}`
    : 'bg-transparent text-control'

  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={() => onSelect(item.key)}
      className={`flex h-7 items-center gap-1.5 rounded-[7px] border-0 px-3 text-[13px] ${tone} ${FOCUS_RING}`}
    >
      {item.key === 'ready' ? (
        <span
          aria-hidden="true"
          className="flex h-3 w-3 items-center justify-center rounded-full bg-evidence"
        >
          <CheckIcon size={7} strokeWidth={4} className="text-white" />
        </span>
      ) : null}
      {item.key === 'processing' ? (
        <span
          aria-hidden="true"
          className="h-3 w-3 rounded-full border-2 border-evidence shadow-[0_0_0_2px_var(--green-halo)]"
        />
      ) : null}
      {item.key === 'failed' ? (
        <WarnIcon size={13} strokeWidth={2.4} className="text-caution" />
      ) : null}
      {item.label}
    </button>
  )
}

/**
 * 单选下拉。
 *
 * 用原生 `<select>`：设计稿画的是 macOS 风格的下拉胶囊，但项目里没有
 * 自己的下拉组件（共用层冻结，不能加），原生 select 的可访问性（键盘、
 * 读屏、触屏）比手搓一个 combobox 靠谱。
 */
function Select<T extends string>({
  label,
  showLabel = false,
  value,
  options,
  onChange,
}: {
  label: string
  /** 为 true 时按钮文字是「类型：全部」，否则只显示选中项（「最近更新」）。 */
  showLabel?: boolean
  value: T
  options: readonly { key: T; label: string }[]
  onChange: (value: T) => void
}) {
  const t = useTranslations('library.filterBar')
  const current = options.find((o) => o.key === value)?.label ?? value

  return (
    <label
      className={`relative flex h-[30px] items-center gap-1.5 rounded-[8px] bg-glass pr-2.5 pl-3 text-[13px] text-control has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-evidence ${CONTROL_SHADOW}`}
    >
      <span className="whitespace-nowrap">{showLabel ? t('labelWithValue', { label, value: current }) : current}</span>
      <ChevronsUpDown
        size={12}
        strokeWidth={2.2}
        aria-hidden="true"
        className="text-body-secondary"
      />
      <select
        value={value}
        aria-label={label}
        onChange={(e) => onChange(e.target.value as T)}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      >
        {options.map((option) => (
          <option key={option.key} value={option.key}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}
