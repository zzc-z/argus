import { useTranslations } from 'use-intl'

import { WarnIcon } from '@/components/argus'
import { PILL_GHOST, PILL_PRIMARY } from '@/components/shell/styles'

import type { GraphFailure } from '../../lib/useGraphData'

/**
 * 引用取失败：说清楚失败几次、成功几次。「重试」只重取失败的；部分成功时可以先看已取到的。
 * 琥珀色只用在警示图标上（琥珀 = 需要处理）。
 */
export interface GraphFailureCardProps {
  failure: GraphFailure
  onRetry: () => void
  onShowPartial: () => void
}

export function GraphFailureCard({ failure, onRetry, onShowPartial }: GraphFailureCardProps) {
  const t = useTranslations('graph.failureCard')
  return (
    <div
      role="alert"
      className="absolute top-1/2 left-1/2 w-[380px] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-glass px-7 pt-[26px] pb-6 text-center shadow-popover backdrop-blur-[30px]"
    >
      <span className="mx-auto grid h-10 w-10 place-items-center rounded-[12px] bg-caution-bg text-caution">
        <WarnIcon />
      </span>
      <h1 className="mt-3.5 mb-0 text-[17px] font-semibold text-title">{t('title')}</h1>
      <p className="mt-1.5 mb-0 text-[13px] leading-[21px] break-words text-body-secondary">{t(keyOf(failure), { failed: failure.failed, loaded: failure.loaded, reason: failure.reason })}</p>
      <div className="mt-5 flex justify-center gap-2">
        <button type="button" onClick={onRetry} className={PILL_PRIMARY}>
          {t('retry')}
        </button>
        {failure.loaded > 0 ? (
          <button type="button" onClick={onShowPartial} className={PILL_GHOST}>
            {t('showPartial')}
          </button>
        ) : null}
      </div>
    </div>
  )
}

function keyOf({ failed, loaded }: GraphFailure): 'reasonOnly' | 'allFailed' | 'someFailed' {
  if (failed === 0) return 'reasonOnly'
  if (loaded === 0) return 'allFailed'
  return 'someFailed'
}
