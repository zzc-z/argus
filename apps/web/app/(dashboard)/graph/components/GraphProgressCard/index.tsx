import { useTranslations } from 'use-intl'

import type { GraphProgress } from '../../lib/useGraphData'

/**
 * 取数期间画布中间的卡：真实进度「已读完几次研究的引用」+ 10 小段进度块。
 * 不用百分比进度条、不转圈（设计规范）。
 */
const SEGMENTS = Array.from({ length: 10 }, (_, i) => i + 1)

export function GraphProgressCard({ progress }: { progress: GraphProgress | null }) {
  const t = useTranslations('graph.progress')
  const ratio = progress && progress.total > 0 ? progress.done / progress.total : 0
  return (
    <div className="absolute top-1/2 left-1/2 w-[340px] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-glass px-7 py-6 text-center shadow-popover backdrop-blur-[30px]">
      <h1 className="m-0 text-[17px] font-semibold text-title">{t('title')}</h1>
      {progress ? (
        <>
          <output className="mt-2.5 block text-[12.5px] text-body-secondary tabular-nums">
            {t('done', { done: progress.done, total: progress.total })}
          </output>
          <div aria-hidden="true" className="mt-2.5 flex justify-center gap-[3px]">
            {SEGMENTS.map((segment) => (
              <span
                key={segment}
                className={`h-1 w-3.5 rounded-sm ${segment <= ratio * SEGMENTS.length ? 'bg-evidence' : 'bg-progress-pending'}`}
              />
            ))}
          </div>
        </>
      ) : null}
    </div>
  )
}
