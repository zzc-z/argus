'use client'

import { Check, ChevronDown, TriangleAlert } from 'lucide-react'

import {
  SORT_OPTIONS,
  STATUS_FILTERS,
  TYPE_FILTERS,
  type SortKey,
  type StatusFilter,
} from '../../lib/libraryTypes'
import type { SourceTypeV } from '@/lib/api/sources'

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
  type: 'all' | SourceTypeV
  sort: SortKey
  onStatusChange: (value: StatusFilter) => void
  onTypeChange: (value: 'all' | SourceTypeV) => void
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
  return (
    <div className="flex items-center gap-2.5">
      <fieldset className="m-0 flex rounded-[9px] border-0 bg-black/[0.055] p-0.5">
        <legend className="sr-only">按状态筛选</legend>
        {STATUS_FILTERS.map((item) => (
          <StatusSegment
            key={item.key}
            item={item}
            active={status === item.key}
            onSelect={onStatusChange}
          />
        ))}
      </fieldset>

      <Select
        label="类型"
        value={type}
        options={TYPE_FILTERS}
        onChange={onTypeChange}
      />

      <Select
        label="排序"
        value={sort}
        options={SORT_OPTIONS}
        onChange={onSortChange}
      />

      <span className="flex-1" />

      <span className="text-[12.5px] text-body-tertiary">
        研究时会检索并引用这里的资料
      </span>
    </div>
  )
}

/** 分段控件里的一项。图标随状态变化，是状态不能只靠颜色的补充。 */
function StatusSegment({
  item,
  active,
  onSelect,
}: {
  item: { key: StatusFilter; label: string }
  active: boolean
  onSelect: (value: StatusFilter) => void
}) {
  const className = active
    ? 'h-7 rounded-[7px] bg-surface px-3 text-[13px] font-medium text-title shadow-[0_0_0_0.5px_rgb(0_0_0/0.1),0_1px_2px_rgb(20_22_26/0.06)]'
    : 'flex h-7 items-center gap-1.5 rounded-[7px] bg-transparent px-3 text-[13px] text-body'

  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={() => onSelect(item.key)}
      className={className}
    >
      {item.key === 'ready' ? (
        <span
          aria-hidden="true"
          className="flex h-3 w-3 items-center justify-center rounded-full bg-evidence"
        >
          <Check size={7} strokeWidth={4} className="text-white" />
        </span>
      ) : null}
      {item.key === 'processing' ? (
        <span
          aria-hidden="true"
          className="h-3 w-3 rounded-full border-2 border-evidence bg-surface shadow-[0_0_0_2px_var(--green-halo)]"
        />
      ) : null}
      {item.key === 'failed' ? (
        <TriangleAlert size={13} strokeWidth={2.4} className="text-caution" />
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
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: readonly { key: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <label className="flex h-[30px] items-center gap-1.5 rounded-[8px] bg-glass px-3 text-[13px] text-body shadow-[0_0_0_0.5px_rgb(0_0_0/0.14),inset_0_1px_0_#fff]">
      <span className="whitespace-nowrap">
        {label}：{options.find((o) => o.key === value)?.label ?? value}
      </span>
      <ChevronDown size={12} strokeWidth={2.2} className="text-body-secondary" />
      <select
        value={value}
        aria-label={label}
        onChange={(e) => onChange(e.target.value as T)}
        className="absolute h-px w-px overflow-hidden opacity-0"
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
