import { ChevronLeft, ChevronRight } from 'lucide-react'

import { CONTROL_SHADOW, FOCUS_RING } from '../../lib/styles'

/**
 * 列表底部的分页（设计稿 `LibList.dc.html` 的 nav）。
 *
 * 后端 `GET /sources` 一次返回全部，所以分页在前端做；不到一页时不画（
 * 「第 1 页，共 1 页」没有信息量）。
 */
export interface LibraryPagerProps {
  page: number
  pageCount: number
  onChange: (page: number) => void
}

export function LibraryPager({ page, pageCount, onChange }: LibraryPagerProps) {
  if (pageCount <= 1) return null

  const hasPrev = page > 1
  const hasNext = page < pageCount

  return (
    <nav
      aria-label="分页"
      className="mt-3.5 flex items-center justify-center gap-3 text-[12.5px] text-body-secondary"
    >
      <button
        type="button"
        aria-label="上一页"
        disabled={!hasPrev}
        onClick={() => onChange(page - 1)}
        className={`flex h-7 w-7 items-center justify-center rounded-[8px] ${FOCUS_RING} ${
          hasPrev ? `bg-glass text-control ${CONTROL_SHADOW}` : 'bg-transparent text-strong'
        }`}
      >
        <ChevronLeft size={15} strokeWidth={2} aria-hidden="true" />
      </button>
      <span>
        第 {page} 页，共 {pageCount} 页
      </span>
      <button
        type="button"
        aria-label="下一页"
        disabled={!hasNext}
        onClick={() => onChange(page + 1)}
        className={`flex h-7 w-7 items-center justify-center rounded-[8px] ${FOCUS_RING} ${
          hasNext ? `bg-glass text-control ${CONTROL_SHADOW}` : 'bg-transparent text-strong'
        }`}
      >
        <ChevronRight size={15} strokeWidth={2} aria-hidden="true" />
      </button>
    </nav>
  )
}
