'use client'

import { AnimatePresence, m } from 'motion/react'
import { useState } from 'react'
import { Trash2 } from 'lucide-react'

import { DURATION, EASE, enterVariants } from '@/lib/motion'

/**
 * 批量操作条（勾选后从底部浮出）。
 *
 * 设计稿 `LibBatch.dc.html` / `LibList.dc.html` 的 `selecting` 态：底部
 * 浮出玻璃条，左边勾选图标 + 「已选 N 份」+「全选本页」，右边「取消选择」
 * 与「删除」。
 *
 * 删除前弹一个确认：**「删除后，研究将不能再检索和引用它们」**——这是不可
 * 撤销的操作（连带删掉它的全部切片与向量），必须在动手前把后果说清楚。
 *
 * 用组件内的确认弹层而不是 `window.confirm`：设计稿画的是气泡确认卡，
 * 且 `window.confirm` 在部分浏览器里被拦截。
 */
export interface LibraryBatchBarProps {
  selectedCount: number
  /** 本页可选的条数——「全选本页」据此判断是否已全选。 */
  pageCount: number
  /** 全选本页。 */
  onSelectAll: () => void
  /** 取消选择。 */
  onClear: () => void
  /** 确认删除。 */
  onDelete: () => void
}

export function LibraryBatchBar({
  selectedCount,
  pageCount,
  onSelectAll,
  onClear,
  onDelete,
}: LibraryBatchBarProps) {
  const [confirming, setConfirming] = useState(false)
  const allSelected = pageCount > 0 && selectedCount === pageCount

  return (
    <AnimatePresence>
      {selectedCount > 0 ? (
        <m.div
          key="bar"
          variants={enterVariants}
          initial="hidden"
          animate="visible"
          exit="hidden"
          transition={{ duration: DURATION.fold, ease: EASE }}
          className="pointer-events-none absolute inset-x-0 bottom-7 z-20 flex justify-center"
        >
          <div className="pointer-events-auto flex h-14 w-[520px] items-center gap-2.5 rounded-[18px] bg-glass px-4 pl-[18px] shadow-glass backdrop-blur-[30px]">
            <span className="flex h-[18px] w-[18px] items-center justify-center rounded-[5px] bg-title">
              <svg
                width="10"
                height="10"
                viewBox="0 0 24 24"
                fill="none"
                stroke="var(--btn-primary-text)"
                strokeWidth="3.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m5 12 5 5L20 7" />
              </svg>
            </span>
            <span className="text-[13.5px] font-semibold">已选 {selectedCount} 份</span>
            <button
              type="button"
              onClick={onSelectAll}
              className="bg-transparent text-[13px] text-body-secondary"
            >
              {allSelected ? '取消全选' : '全选本页'}
            </button>
            <span className="flex-1" />
            <button
              type="button"
              onClick={onClear}
              className="rounded-pill bg-transparent px-3 text-[13px] text-body"
            >
              取消选择
            </button>
            <span className="relative">
              <button
                type="button"
                aria-expanded={confirming}
                onClick={() => setConfirming((v) => !v)}
                className="flex h-[34px] items-center gap-1.5 rounded-pill bg-btn-primary px-3.5 pl-3 text-[13.5px] font-medium text-btn-primary-text shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_2px_6px_rgb(20_22_26/0.16)]"
              >
                <Trash2 size={14} strokeWidth={2} />
                删除
              </button>

              <AnimatePresence>
                {confirming ? (
                  <m.div
                    key="confirm"
                    variants={enterVariants}
                    initial="hidden"
                    animate="visible"
                    exit="hidden"
                    transition={{ duration: DURATION.fold, ease: EASE }}
                    role="alertdialog"
                    aria-label="确认删除"
                    className="absolute right-[-10px] bottom-[calc(100%+14px)] w-[300px] rounded-[14px] bg-glass px-4 py-3.5 text-left shadow-popover backdrop-blur-[30px]"
                  >
                    <div className="text-[14px] font-semibold">
                      删除这 {selectedCount} 份资料？
                    </div>
                    <div className="mt-1 text-[12.5px] leading-[19px] text-body-secondary">
                      删除后，研究将不能再检索和引用它们。
                    </div>
                    <div className="mt-3 flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirming(false)}
                        className="h-7 rounded-[8px] bg-black/[0.05] px-3 text-[12.5px] text-title"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirming(false)
                          onDelete()
                        }}
                        className="h-7 rounded-[8px] bg-btn-primary px-3 text-[12.5px] font-medium text-btn-primary-text"
                      >
                        删除
                      </button>
                    </div>
                  </m.div>
                ) : null}
              </AnimatePresence>
            </span>
          </div>
        </m.div>
      ) : null}
    </AnimatePresence>
  )
}
