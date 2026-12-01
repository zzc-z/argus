'use client'

import { useTranslations } from 'use-intl'

import { SkeletonToolbar } from '@/components/argus'

import { RANGES } from '../../lib/stats'
import { OverviewSkeleton } from '../OverviewSkeleton'

/**
 * 概览的整页加载占位（`loading.tsx` 与首次进入用）。中间的数字卡与图表**就是**页面
 * 加载分支用的 `OverviewSkeleton`，这里只补它外面那层页面框：工具栏、`px-10 pt-1`、
 * 最宽 1120px，以及右上角时间段切换的静态轮廓（默认选中「近 30 天」，与页面初值一致）。
 *
 * 不走 `LoaderFrame` 的延迟淡入：页面挂上后这份骨架是立刻显示的，两边保持一致才不闪。
 */
const DEFAULT_RANGE = '30d'

export function OverviewPageSkeleton() {
  const t = useTranslations('overview')
  return (
    <div className="flex min-h-full flex-col">
      <SkeletonToolbar title={t('page.title')} />
      <div className="px-10 pt-1 pb-12">
        <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-3.5">
          <span aria-hidden="true" className="flex gap-0.5 self-end rounded-pill bg-muted p-[3px]">
            {RANGES.map((r) => (
              <span
                key={r.value}
                className={`rounded-pill px-3.5 py-1 text-[13px] ${
                  r.value === DEFAULT_RANGE
                    ? 'bg-surface font-medium text-title shadow-[0_0_0_0.5px_var(--ring),0_1px_2px_rgb(0_0_0/6%)]'
                    : 'text-body-secondary'
                }`}
              >
                {t(`ranges.${r.value}`)}
              </span>
            ))}
          </span>
          <OverviewSkeleton total={null} failure={null} />
        </div>
      </div>
    </div>
  )
}
