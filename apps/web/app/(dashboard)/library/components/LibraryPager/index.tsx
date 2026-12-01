import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useTranslations } from 'use-intl'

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
  const t = useTranslations('library.pager')
  if (pageCount <= 1) return null

  const hasPrev = page > 1
  const hasNext = page < pageCount

  return (
    <nav
      aria-label={t('label')}
      className="mt-3.5 flex items-center justify-center gap-3 text-[12.5px] text-body-secondary"
    >
      <button
        type="button"
        aria-label={t('prev')}
        disabled={!hasPrev}
        onClick={() => onChange(page - 1)}
        className={`flex h-7 w-7 items-center justify-center rounded-[8px] ${FOCUS_RING} ${
          hasPrev ? `bg-glass text-control ${CONTROL_SHADOW}` : 'bg-transparent text-strong'
        }`}
      >
        <ChevronLeft size={15} strokeWidth={2} aria-hidden="true" />
      </button>
      <span>
        {t('status', { page, pageCount })}
      </span>
      <button
        type="button"
        aria-label={t('next')}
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
