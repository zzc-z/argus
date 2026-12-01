'use client'

import { AnimatePresence, m } from 'motion/react'
import { useState } from 'react'
import { useTranslations } from 'use-intl'

import { DURATION, EASE, enterVariants } from '@/lib/motion'
import { CheckIcon, TrashIcon } from '../LibraryIcons'
import { BTN_PRIMARY_SHADOW, FOCUS_RING } from '../../lib/styles'

/**
 * 批量操作条（勾选后从底部浮出）。
 *
 * 设计稿 `LibBatch.dc.html` / `LibList.dc.html` 的 `selecting` 态：底部浮出玻璃条，
 * 左边勾选图标 + 「已选 N 份」+「全选本页」，右边「取消选择」与「删除」。
 *
 * 删除前弹一个气泡确认：**「删除后，研究将不能再检索和引用它们」**——这是不可
 * 撤销的操作（连带删掉它的全部切片与向量），必须在动手前把后果说清楚。
 *
 * 定位：画板里浮在面板底部 28px 处（`absolute; bottom: 28px`）。这里用
 * `mt-auto` 把容器推到列表区域（撑满面板的 flex 列）的底部——列表只有几行时
 * 也停在面板底部，而不是贴着最后一行把它盖住；列表很长时 `sticky bottom-7`
 * 让它随滚动始终钉在底部。
 */
export interface LibraryBatchBarProps {
  selectedCount: number
  /** 全选本页。 */
  onSelectAll: () => void
  /** 取消选择。 */
  onClear: () => void
  /** 确认删除。 */
  onDelete: () => void
}

export function LibraryBatchBar({
  selectedCount,
  onSelectAll,
  onClear,
  onDelete,
}: LibraryBatchBarProps) {
  const t = useTranslations('library.batch')
  const [confirming, setConfirming] = useState(false)

  return (
    <div className="pointer-events-none sticky bottom-7 z-20 mt-auto h-0">
      <AnimatePresence>
        {selectedCount > 0 ? (
          <m.section
            key="bar"
            aria-label={t('label')}
            variants={enterVariants}
            initial="hidden"
            animate="visible"
            exit="hidden"
            transition={{ duration: DURATION.fold, ease: EASE }}
            className="pointer-events-auto absolute bottom-0 left-1/2 flex h-14 w-[520px] -translate-x-1/2 items-center gap-2.5 rounded-[18px] bg-glass pr-2.5 pl-[18px] shadow-glass backdrop-blur-[30px] backdrop-saturate-170"
          >
            <span
              aria-hidden="true"
              className="flex h-[18px] w-[18px] items-center justify-center rounded-cite bg-btn-primary"
            >
              <CheckIcon size={10} strokeWidth={3.6} className="text-btn-primary-text" />
            </span>
            <span className="text-[13.5px] font-semibold">{t('selected', { count: selectedCount })}</span>
            <button
              type="button"
              onClick={onSelectAll}
              className={`h-[30px] rounded-pill bg-transparent px-2.5 text-[13px] text-body-secondary ${FOCUS_RING}`}
            >
              {t('selectPage')}
            </button>
            <span className="flex-1" />
            <button
              type="button"
              onClick={onClear}
              className={`h-8 rounded-pill bg-transparent px-3 text-[13px] text-control ${FOCUS_RING}`}
            >
              {t('clear')}
            </button>
            <span className="relative">
              <button
                type="button"
                aria-expanded={confirming}
                onClick={() => setConfirming((v) => !v)}
                className={`flex h-[34px] items-center gap-1.5 rounded-pill bg-btn-primary pr-3.5 pl-3 text-[13.5px] font-medium text-btn-primary-text ${BTN_PRIMARY_SHADOW} ${FOCUS_RING}`}
              >
                <TrashIcon size={14} />
                {t('delete')}
              </button>

              <AnimatePresence>
                {confirming ? (
                  <ConfirmCard
                    count={selectedCount}
                    onCancel={() => setConfirming(false)}
                    onConfirm={() => {
                      setConfirming(false)
                      onDelete()
                    }}
                  />
                ) : null}
              </AnimatePresence>
            </span>
          </m.section>
        ) : null}
      </AnimatePresence>
    </div>
  )
}

/** 删除确认气泡：右下带小三角指向「删除」按钮。 */
function ConfirmCard({
  count,
  onCancel,
  onConfirm,
}: {
  count: number
  onCancel: () => void
  onConfirm: () => void
}) {
  const t = useTranslations('library.batch')
  return (
    <m.div
      key="confirm"
      variants={enterVariants}
      initial="hidden"
      animate="visible"
      exit="hidden"
      transition={{ duration: DURATION.fold, ease: EASE }}
      role="alertdialog"
      aria-label={t('confirmLabel')}
      className="absolute right-[-10px] bottom-[calc(100%+14px)] w-[300px] rounded-card bg-glass px-4 pt-3.5 pb-3 text-left shadow-popover backdrop-blur-[30px] backdrop-saturate-170"
    >
      <span
        aria-hidden="true"
        className="absolute right-[38px] -bottom-1.5 h-3 w-3 rotate-45 bg-surface shadow-[0.5px_0.5px_0_color-mix(in_srgb,var(--text-title)_16%,transparent)]"
      />
      <div className="text-[14px] font-semibold">{t('confirmTitle', { count })}</div>
      <div className="mt-1 text-[12.5px] leading-[19px] text-body-secondary">
        {t('confirmText')}
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className={`h-7 rounded-[8px] bg-muted px-3 text-[12.5px] text-title ${FOCUS_RING}`}
        >
          {t('cancel')}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`h-7 rounded-[8px] bg-btn-primary px-3 text-[12.5px] font-medium text-btn-primary-text ${FOCUS_RING}`}
        >
          {t('delete')}
        </button>
      </div>
    </m.div>
  )
}
