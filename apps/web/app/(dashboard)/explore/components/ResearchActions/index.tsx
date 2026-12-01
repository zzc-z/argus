'use client'

import { useTranslations } from 'use-intl'

/**
 * 研究页的操作行。
 *
 * 设计稿的工具栏右侧胶囊只画了「分享」和「更多」——分享后端没有，
 * 「更多」没有具体动作。两个真正有用的动作（新建会话 / 查看详情）
 * 放在标题下方这一行。
 */
export interface ResearchActionsProps {
  /** 当前有没有一轮（决定「新建会话」是否显示）。 */
  hasRun: boolean
  /** 检查器抽屉是否展开。 */
  inspectorOpen: boolean
  onNewSession: () => void
  onToggleInspector: () => void
}

export function ResearchActions({
  hasRun,
  inspectorOpen,
  onNewSession,
  onToggleInspector,
}: ResearchActionsProps) {
  const t = useTranslations('research.actions')
  return (
    <div className="flex items-center gap-2 px-12 pt-3">
      {hasRun ? (
        <button
          type="button"
          onClick={onNewSession}
          aria-label={t('newSessionLabel')}
          className="flex h-7 items-center gap-1.5 rounded-pill px-2.5 text-[12.5px] text-body-secondary transition-colors hover:bg-muted"
        >
          <span aria-hidden="true" className="text-[14px] leading-none">
            +
          </span>
          {t('newSession')}
        </button>
      ) : null}
      <button
        type="button"
        onClick={onToggleInspector}
        aria-pressed={inspectorOpen}
        className="flex h-7 items-center rounded-pill px-2.5 text-[12.5px] text-body-secondary transition-colors hover:bg-muted"
      >
        {inspectorOpen ? t('hideDetails') : t('showDetails')}
      </button>
    </div>
  )
}
