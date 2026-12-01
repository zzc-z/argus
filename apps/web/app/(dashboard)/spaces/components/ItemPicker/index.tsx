'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'use-intl'

/**
 * 往空间里添加研究 / 资料的选择弹窗：搜索 + 复选 + 确认。
 *
 * 用原生 `<dialog>` 的 `showModal()`：焦点陷阱、Esc 关闭、关闭后焦点归还都是浏览器自带的。
 * 关闭一律走 `dialog.close()`，由 `onClose` 事件通知父组件卸载。
 */
export interface PickerItem {
  id: number
  label: string
  /** 右侧的补充信息（时间、版本）。 */
  meta: string
}

export interface ItemPickerProps {
  title: string
  items: readonly PickerItem[]
  /** 一项都没有时的说明。 */
  emptyText: string
  onAdd: (ids: number[]) => void
  onClose: () => void
}

export function ItemPicker({ title, items, emptyText, onAdd, onClose }: ItemPickerProps) {
  const t = useTranslations('spaces.itemPicker')
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set())
  const q = query.trim().toLowerCase()
  const matched = q ? items.filter((item) => item.label.toLowerCase().includes(q)) : items

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  const toggle = (id: number) =>
    setPicked((prev) => new Set(prev.has(id) ? [...prev].filter((v) => v !== id) : [...prev, id]))

  return (
    <dialog
      ref={dialogRef}
      aria-label={title}
      onClose={onClose}
      className="m-auto max-h-[70vh] w-[520px] flex-col gap-3 rounded-card border-0 bg-glass p-4 text-title shadow-popover backdrop-blur-[30px] open:flex backdrop:bg-[color-mix(in_srgb,var(--text-title)_20%,transparent)]"
    >
      <h2 className="m-0 text-[15px] font-semibold">{title}</h2>
      <input
        type="search"
        aria-label={t('search')}
        placeholder={t('search')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="h-8 shrink-0 rounded-pill border-0 bg-muted px-3 text-[13px] text-title outline-none placeholder:text-body-tertiary focus-visible:ring-2 focus-visible:ring-evidence"
      />
      <ul className="m-0 min-h-0 flex-1 list-none overflow-y-auto p-0">
        {matched.map((item) => (
          <li key={item.id}>
            <label className="flex cursor-pointer items-center gap-2.5 rounded-row px-2 py-2 text-[13px] hover:bg-muted">
              <input
                type="checkbox"
                checked={picked.has(item.id)}
                onChange={() => toggle(item.id)}
                className="accent-[var(--green)]"
              />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              <span className="shrink-0 text-[12px] text-body-tertiary">{item.meta}</span>
            </label>
          </li>
        ))}
      </ul>
      {matched.length === 0 ? (
        <p className="m-0 text-center text-[13px] text-body-tertiary">
          {items.length === 0 ? emptyText : t('noMatch')}
        </p>
      ) : null}
      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          className="h-8 rounded-pill bg-muted px-3.5 text-[13px] text-control focus-visible:outline-2 focus-visible:outline-evidence"
        >
          {t('cancel')}
        </button>
        <button
          type="button"
          disabled={picked.size === 0}
          onClick={() => {
            onAdd([...picked])
            dialogRef.current?.close()
          }}
          className="h-8 rounded-pill bg-btn-primary px-3.5 text-[13px] font-medium text-btn-primary-text shadow-btn-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-evidence disabled:opacity-60"
        >
          {t('add', { count: picked.size })}
        </button>
      </div>
    </dialog>
  )
}
