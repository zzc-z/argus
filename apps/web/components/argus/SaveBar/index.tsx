'use client'

import { AnimatePresence, m } from 'motion/react'

import { IconSpan } from '@/components/common/IconSpan'
import { DURATION, EASE } from '@/lib/motion'

/**
 * 设置页底部的保存条。
 *
 * 视觉规格来自设计稿 `docs/design/handoff/components/SaveBar.dc.html`：
 * 浮在底部中央的玻璃条，四种结果——有改动 / 保存成功 / 没有改动 / 保存失败。
 *
 * `role="status" aria-live="polite"`：保存结果要读屏器念出来（设计稿里
 * 就是这么标的）。项目已知的 a11y 缺口是「全局无 polite live region」
 * （docs/TODO-frontend-a11y-platform-ui.md），这里正好补上一处。
 *
 * 动效：从底部升起、保存成功变绿色结果、稍后自动收起。
 */

/** 保存条的四种状态。 */
export type SaveBarKind = 'dirty' | 'saved' | 'nochange' | 'failed'

export interface SaveBarProps {
  kind: SaveBarKind
  /** 改动的处数（kind='dirty' 时显示「有 N 处改动未保存」）。 */
  count?: number
  /** 失败原因（kind='failed' 时显示）。 */
  reason?: string
  onSave?: () => void
  onDiscard?: () => void
}

export function SaveBar({ kind, count = 1, reason, onSave, onDiscard }: SaveBarProps) {
  return (
    <AnimatePresence>
      {kind !== 'nochange' ? (
        <m.output
          key="bar"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={{ duration: DURATION.fold, ease: EASE }}
          // <output> 元素的隐式 ARIA 角色就是 status（带 aria-live="polite"），
          // 不用手写 role="status"——既满足语义又不用抑制 lint。
          aria-live="polite"
          className="flex h-14 w-full items-center gap-2.5 rounded-[18px] bg-glass py-0 pl-[18px] pr-2.5 shadow-glass"
        >
          {kind === 'dirty' ? (
            <>
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-btn-primary" />
              <span className="text-[13.5px] font-medium text-title">
                有 {count} 处改动未保存
              </span>
              <span className="flex-1" />
              <button
                type="button"
                onClick={onDiscard}
                className="h-8 rounded-pill bg-transparent px-3 text-[13px] text-body transition-colors hover:bg-muted"
              >
                放弃
              </button>
              <button
                type="button"
                onClick={onSave}
                className="h-[34px] rounded-pill bg-btn-primary px-4 text-[13.5px] font-medium text-btn-primary-text shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_2px_6px_rgb(20_22_26/0.16)]"
              >
                保存更改
              </button>
            </>
          ) : null}

          {kind === 'saved' ? (
            <>
              <span
                aria-hidden="true"
                className="flex h-5 w-5 items-center justify-center rounded-full bg-evidence"
              >
                <IconSpan name="check" size={13} className="text-white" />
              </span>
              <span className="text-[13.5px] font-semibold text-evidence-text">配置已保存</span>
              <span className="text-[12.5px] text-body-secondary">只提交了你改动过的内容</span>
            </>
          ) : null}

          {kind === 'failed' ? (
            <>
              <IconSpan name="warning" size={18} className="text-caution" />
              <span className="text-[13.5px] font-semibold text-caution">保存失败</span>
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-body-secondary">
                {reason ? `${reason}，改动还在，可以再试一次` : '改动还在，可以再试一次'}
              </span>
              <button
                type="button"
                onClick={onSave}
                className="h-[34px] rounded-pill bg-btn-primary px-4 text-[13.5px] font-medium text-btn-primary-text"
              >
                重试
              </button>
            </>
          ) : null}
        </m.output>
      ) : null}
    </AnimatePresence>
  )
}
