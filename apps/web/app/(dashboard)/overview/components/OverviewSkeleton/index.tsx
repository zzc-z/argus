import { WarnIcon } from '@/components/argus'

/**
 * 概览还没有数据时的骨架：加载中（灰块 + 一行进度文字）与加载失败（琥珀提示条 + 「—」与灰柱）。
 * 数字卡和图表的位置先占住，数据到达时页面不跳。骨架对读屏隐藏，不闪烁、没有流光。
 *
 * 设计稿：`docs/design/proposals/empty-states.html` 的「概览：加载中 / 加载失败」。
 */
export interface OverviewSkeletonProps {
  /** 研究总数；null = 还没拿到。 */
  total: number | null
  /** null = 还在加载。 */
  failure: { reason: string; onRetry: () => void } | null
}

const TILES = ['研究次数', '平均用时', 'Token 用量', '引用']
const CHARTS = [
  { title: '每天的研究次数', step: 53 },
  { title: '每天的 Token 用量', step: 37 },
]
const BARS = Array.from({ length: 24 }, (_, i) => i)
const CARD = 'rounded-card bg-surface px-4 pt-3.5 pb-4 shadow-[0_0_0_0.5px_var(--ring)]'

export function OverviewSkeleton({ total, failure }: OverviewSkeletonProps) {
  return (
    <>
      {failure ? <FailureBar reason={failure.reason} onRetry={failure.onRetry} /> : null}
      <div aria-hidden="true" className="grid grid-cols-4 gap-3.5">
        {TILES.map((title) => (
          <div key={title} className={CARD}>
            <p className="m-0 text-[12.5px] font-medium text-body-secondary">{title}</p>
            {failure ? (
              <p className="mt-1.5 mb-0 text-[28px] leading-[34px] font-semibold text-disabled">—</p>
            ) : (
              <div className="mt-[9px] h-7 w-[56%] rounded-md bg-muted" />
            )}
            <div className="mt-2.5 h-2 w-[72%] rounded bg-muted" />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="grid grid-cols-2 gap-3.5">
        {CHARTS.map((chart) => (
          <div key={chart.title} className={`${CARD} flex h-[246px] flex-col`}>
            <p className="mt-0 mb-2.5 text-[14px] font-semibold text-disabled">{chart.title}</p>
            <div className="flex flex-1 items-end justify-around gap-1.5 border-b border-divider">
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
      {failure ? null : (
        <output className="block text-center text-[13px] text-body-secondary">
          {total === null ? '正在汇总研究…' : `正在汇总 ${total} 次研究…`}
        </output>
      )}
    </>
  )
}

function FailureBar({ reason, onRetry }: { reason: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex items-center gap-2.5 rounded-[12px] bg-caution-bg px-3.5 py-2.5 text-[13px] text-caution">
      <WarnIcon />
      <span className="min-w-0 break-words">没能加载统计：{reason}。</span>
      <button
        type="button"
        onClick={onRetry}
        className="ml-auto h-7 shrink-0 rounded-pill bg-surface px-3 text-[12.5px] font-medium focus-visible:outline-2 focus-visible:outline-evidence"
      >
        重试
      </button>
    </div>
  )
}
