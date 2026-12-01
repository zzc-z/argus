import { Maximize, Minus, Plus } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslations } from 'use-intl'

/**
 * 画布左下角：放大 / 缩小 / 适应画面，外加一行操作提示。
 */
export interface ZoomControlsProps {
  onZoomIn: () => void
  onZoomOut: () => void
  onFit: () => void
}

export function ZoomControls({ onZoomIn, onZoomOut, onFit }: ZoomControlsProps) {
  const t = useTranslations('graph.zoom')
  return (
    <div className="absolute bottom-3 left-3 flex items-center gap-3">
      <div className="flex flex-col gap-0.5 rounded-card bg-glass p-1 shadow-glass backdrop-blur-[30px]">
        <ZoomButton label={t('zoomIn')} onClick={onZoomIn}>
          <Plus size={14} strokeWidth={2} aria-hidden="true" />
        </ZoomButton>
        <ZoomButton label={t('zoomOut')} onClick={onZoomOut}>
          <Minus size={14} strokeWidth={2} aria-hidden="true" />
        </ZoomButton>
        <ZoomButton label={t('fit')} onClick={onFit}>
          <Maximize size={13} strokeWidth={2} aria-hidden="true" />
        </ZoomButton>
      </div>
      <span className="text-[12px] text-body-tertiary">{t('hint')}</span>
    </div>
  )
}

function ZoomButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="grid h-7 w-7 place-items-center rounded-lg text-body-secondary transition-colors hover:bg-[color-mix(in_srgb,var(--text-title)_6%,transparent)] hover:text-title focus-visible:outline-2 focus-visible:outline-evidence"
    >
      {children}
    </button>
  )
}
