'use client'

import { AnimatePresence, m } from 'motion/react'
import type { ReactNode } from 'react'
import { useTranslations } from 'use-intl'

import { DURATION, EASE } from '@/lib/motion'

/**
 * 设置页底部的保存条。
 *
 * 逐项照设计稿 `docs/design/handoff/components/SaveBar.dc.html` /
 * `SaveBarStates.dc.html`（暗色对照 `dark/SaveBarDark.dc.html`）：560px 宽、
 * 56px 高、18px 圆角的玻璃条，四种结果——有改动 / 配置已保存 / 没有需要
 * 保存的改动 / 保存失败。
 *
 * `kind` 为 null 时不显示（出入场有动画：从底部升起、收起时下沉）。
 *
 * `<output>` 的隐式 ARIA 角色就是 status（带 aria-live="polite"），保存结果
 * 会被读屏念出来（画板标的也是 role="status" aria-live="polite"）。
 */

/** 保存条的四种状态。 */
export type SaveBarKind = 'dirty' | 'saved' | 'nochange' | 'failed'

export interface SaveBarProps {
  /** null = 不显示。 */
  kind: SaveBarKind | null
  /** 改动的处数（kind='dirty' 时显示「有 N 处改动未保存」）。 */
  count?: number
  /** 还不能保存的原因（kind='dirty' 时代替改动处数显示）。点保存由调用方把用户带到问题处。 */
  blocked?: string
  /** 失败原因（kind='failed' 时显示）。 */
  reason?: string
  onSave?: () => void
  onDiscard?: () => void
}

/** 主按钮（保存更改 / 重试）：34px 高、石墨底。 */
const PRIMARY =
  'h-[34px] rounded-pill bg-btn-primary px-4 text-[13.5px] font-medium text-btn-primary-text'

export function SaveBar({ kind, count = 1, blocked, reason, onSave, onDiscard }: SaveBarProps) {
  const t = useTranslations('argus.saveBar')
  return (
    <AnimatePresence>
      {kind ? (
        <m.output
          key="bar"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={{ duration: DURATION.fold, ease: EASE }}
          aria-live="polite"
          className="flex h-14 w-[560px] max-w-full items-center gap-2.5 rounded-[18px] bg-savebar pr-2.5 pl-[18px] text-title shadow-savebar backdrop-blur-[30px] backdrop-saturate-[1.7]"
        >
          {CONTENT[kind]({ t, count, blocked, reason, onSave, onDiscard })}
        </m.output>
      ) : null}
    </AnimatePresence>
  )
}

interface ContentProps {
  t: ReturnType<typeof useTranslations<'argus.saveBar'>>
  count: number
  blocked: string | undefined
  reason: string | undefined
  onSave: (() => void) | undefined
  onDiscard: (() => void) | undefined
}

/** 四种状态各自的内容。查表而不是一串条件分支。 */
const CONTENT: Record<SaveBarKind, (p: ContentProps) => ReactNode> = {
  dirty: ({ t, count, blocked, onSave, onDiscard }) => (
    <>
      <span aria-hidden="true" className="h-2 w-2 rounded-full bg-btn-primary" />
      <span
        className={`min-w-0 flex-1 truncate text-[13.5px] font-medium ${blocked ? 'text-caution' : ''}`}
      >
        {blocked ?? t('dirty', { count })}
      </span>
      <button
        type="button"
        onClick={onDiscard}
        className="h-8 rounded-pill bg-transparent px-3 text-[13px] text-control"
      >
        {t('discard')}
      </button>
      <button type="button" onClick={onSave} className={`${PRIMARY} shadow-savebar-btn`}>
        {t('save')}
      </button>
    </>
  ),
  saved: ({ t }) => (
    <>
      <span
        aria-hidden="true"
        className="flex h-5 w-5 items-center justify-center rounded-full bg-evidence text-white"
      >
        <Glyph size={11} strokeWidth={3.4} d="m5 12 5 5L20 7" />
      </span>
      <span className="text-[13.5px] font-semibold text-evidence-text">{t('saved')}</span>
      <span className="text-[12.5px] text-body-secondary">{t('savedHint')}</span>
    </>
  ),
  nochange: ({ t }) => (
    <>
      <span
        aria-hidden="true"
        className="flex h-5 w-5 items-center justify-center rounded-full bg-muted text-body-secondary"
      >
        <Glyph size={12} strokeWidth={2.4} d="M12 11v6M12 7h.01" />
      </span>
      <span className="text-[13.5px] font-medium text-control">{t('nochange')}</span>
    </>
  ),
  failed: ({ t, reason, onSave }) => (
    <>
      <span aria-hidden="true" className="flex text-caution">
        <Glyph size={18} strokeWidth={2.2} d="M12 4 2.5 20h19z M12 10v4M12 17h.01" />
      </span>
      <span className="text-[13.5px] font-semibold text-caution">{t('failed')}</span>
      <span className="min-w-0 flex-1 truncate text-[12.5px] text-body-secondary">
        {reason ? t('failedWithReason', { reason }) : t('failedHint')}
      </span>
      <button type="button" onClick={onSave} className={PRIMARY}>
        {t('retry')}
      </button>
    </>
  ),
}

/** 画板里的线性小图标（原样 path）。 */
function Glyph({ size, strokeWidth, d }: { size: number; strokeWidth: number; d: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  )
}
