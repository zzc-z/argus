import { useTranslations } from 'use-intl'

import { WarnIcon } from '@/components/argus'

/**
 * 概览还没有数据时的骨架：加载中（灰块）与加载失败（琥珀提示条 + 「—」与灰柱）。
 *
 * **几何照真实页面逐项对齐**（`page.tsx` 的 `Tile` / `Card`）：卡片内边距、
 * 标题行高、数字块高度、图表高度、表格行高都取真实值——骨架与内容同尺寸，
 * 数据到达时页面不跳。
 *
 * 真实版式（实测 2026-11-30）：
 * - 数字卡：padding 14/16/16/16；标题 12.5px/18.75 高；数字 28px/34 行高（占 39 高）；备注 12px/18 高。
 * - 图表卡：padding 14/16/12/16；标题行 21 高 + 下边距 8；图表区 200 高。
 * - 排行卡：padding 14/16/12/16；标题行 21 高 + 下边距 8；表格 220 高（表头 30 + 5 行 38）。
 *
 * 骨架对读屏隐藏，不闪烁、没有流光。
 * 设计稿：`docs/design/proposals/empty-states.html` 的「概览：加载中 / 加载失败」。
 */
export interface OverviewSkeletonProps {
  /** 研究总数；null = 还没拿到。 */
  total: number | null
  /** null = 还在加载。 */
  failure: { reason: string; onRetry: () => void } | null
}

/** 标题取 `overview.tiles.<key>` / `overview.charts.<title>`。 */
const TILES = ['count', 'avgDuration', 'tokens', 'citations'] as const
const CHARTS = [
  { title: 'runsTitle', step: 53 },
  { title: 'tokensTitle', step: 37 },
] as const
const BARS = Array.from({ length: 24 }, (_, i) => i)
/** 「最常被引用的资料」真实渲染 6 行（`TOP_N`），行高 33.5px。 */
const TOP_ROWS = ['w-[58%]', 'w-[44%]', 'w-[66%]', 'w-[52%]', 'w-[72%]', 'w-[48%]'] as const
/** 「用时最长的研究」真实渲染 5 行（`SLOW_N`），行高 38px。 */
const SLOW_ROWS = Array.from({ length: 5 }, (_, i) => i)
/** 与真实页面 `page.tsx` 的 `CARD` 同款：白底 + 发丝圈 + 卡片投影。 */
const CARD = 'rounded-card bg-surface px-4 pt-3.5 pb-4 shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-list)]'
/** 图表卡与排行卡的 padding 底部是 12px（真实 `Card` 用 pb-3）。 */
const CARD_CHART = 'rounded-card bg-surface px-4 pt-3.5 pb-3 shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-list)]'

export function OverviewSkeleton({ total, failure }: OverviewSkeletonProps) {
  const t = useTranslations('overview')
  return (
    <>
      {failure ? <FailureBar reason={failure.reason} onRetry={failure.onRetry} /> : null}
      <div aria-hidden="true" className="grid grid-cols-4 gap-3.5">
        {TILES.map((title) => (
          <div key={title} className={CARD}>
            <p className="m-0 text-[12.5px] font-medium text-body-secondary">{t(`tiles.${title}`)}</p>
            {failure ? (
              <p className="mt-1.5 mb-0 text-[28px] leading-[34px] font-semibold text-disabled">—</p>
            ) : (
              <div className="mt-1.5 mb-0 h-[39px] w-[56%] rounded-md bg-muted" />
            )}
            <div className="mt-1 h-[18px] w-[72%] rounded bg-muted" />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="grid grid-cols-2 gap-3.5">
        {CHARTS.map((chart) => (
          <div key={chart.title} className={`${CARD_CHART} flex h-[255px] flex-col`}>
            <p className="mt-0 mb-2 text-[14px] leading-[21px] font-semibold text-disabled">{t(`charts.${chart.title}`)}</p>
            <div className="flex h-[200px] flex-1 items-end justify-around gap-1.5 border-b border-divider">
              {BARS.map((bar) => (
                <span
                  key={bar}
                  className="max-w-7 flex-1 rounded-t bg-muted"
                  style={{ height: `${12 + ((bar * chart.step) % 60)}%` }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      {/* 底部两张排行卡：真实页面有，数据到达前也要占住位置（`page.tsx` 的 `Dashboard`）。 */}
      <div aria-hidden="true" className="grid grid-cols-2 gap-3.5">
        <div className={`${CARD_CHART} flex h-[275px] flex-col`}>
          <p className="mt-0 mb-2 text-[14px] leading-[21px] font-semibold text-disabled">{t('dashboard.topSources')}</p>
          <div className="flex flex-col">
            {TOP_ROWS.map((w, i) => (
              <div key={i} className="grid h-[33.5px] grid-cols-[18px_minmax(0,1fr)_140px_36px] items-center gap-2.5 px-1">
                <span className="h-[19.5px] w-3 rounded bg-muted" />
                <span className={`h-[19.5px] rounded bg-muted ${w}`} />
                <span className="h-2 rounded-[4px] bg-muted" />
                <span className="h-[19.5px] rounded bg-muted" />
              </div>
            ))}
          </div>
        </div>
        <div className={`${CARD_CHART} flex h-[275px] flex-col`}>
          <p className="mt-0 mb-2 text-[14px] leading-[21px] font-semibold text-disabled">{t('dashboard.slowRuns')}</p>
          <div className="flex flex-col">
            <div className="h-[30.25px] border-b-[0.5px] border-divider" />
            {SLOW_ROWS.map((_, i) => (
              <div key={i} className="h-9 border-b-[0.5px] border-divider last:border-b-0" />
            ))}
          </div>
        </div>
      </div>
      {failure ? null : (
        <output className="block text-center text-[13px] text-body-secondary">
          {total === null ? t('skeleton.summarizing') : t('skeleton.summarizingCount', { total })}
        </output>
      )}
    </>
  )
}

function FailureBar({ reason, onRetry }: { reason: string; onRetry: () => void }) {
  const t = useTranslations('overview.skeleton')
  return (
    <div role="alert" className="flex items-center gap-2.5 rounded-[12px] bg-caution-bg px-3.5 py-2.5 text-[13px] text-caution">
      <WarnIcon />
      <span className="min-w-0 break-words">{t('failure', { reason })}</span>
      <button
        type="button"
        onClick={onRetry}
        className="ml-auto h-7 shrink-0 rounded-pill bg-surface px-3 text-[12.5px] font-medium focus-visible:outline-2 focus-visible:outline-evidence"
      >
        {t('retry')}
      </button>
    </div>
  )
}
