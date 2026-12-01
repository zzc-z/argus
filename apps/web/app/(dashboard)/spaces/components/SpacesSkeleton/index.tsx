'use client'

import { useTranslations } from 'use-intl'

import { LoaderFrame, SkeletonBar, SkeletonBlock, SkeletonToolbar } from '@/components/argus'

/**
 * 研究空间列表页的加载骨架。
 *
 * 版式照 `spaces/page.tsx` 的 `SpaceList` 与 `SpaceCard`：带搜索框和「新建空间」的工具栏
 * → `px-10 pt-1`、最宽 1040px → 19px 标题行 → 三列卡片网格（间距 14px，卡最矮 196px，p-4：
 * 34px 图标 + 名称、两行说明、计数胶囊、右下角时间）。
 *
 * 没有空间时页面是空状态，骨架按「有空间」画——这是常见情况。
 */
const CARDS = ['w-2/3', 'w-1/2', 'w-3/5'] as const

export function SpacesSkeleton() {
  const t = useTranslations('spaces')
  return (
    <div className="flex min-h-full flex-col">
      <SkeletonToolbar title={t('list.title')} search={t('list.searchPlaceholder')} add />
      <LoaderFrame label={t('skeleton.loadingSpaces')} className="px-10 pt-1 pb-12">
        <div className="mx-auto w-full max-w-[1040px]">
          <div className="mt-2 mb-3 flex h-[27px] items-center gap-2.5">
            <SkeletonBar className="h-4 w-28" />
            <SkeletonBar className="h-2.5 w-64" />
          </div>
          <div className="grid grid-cols-3 gap-3.5">
            {CARDS.map((w) => (
              <div
                key={w}
                className="flex min-h-[196px] flex-col gap-2.5 rounded-card bg-surface p-4 shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-list)]"
              >
                <div className="flex items-center gap-2.5">
                  <SkeletonBlock className="h-[34px] w-[34px] rounded-[10px]" />
                  <SkeletonBar className={`h-3.5 ${w}`} />
                </div>
                <div className="flex flex-col gap-2 pt-1">
                  <SkeletonBar className="w-full" />
                  <SkeletonBar className="w-3/4" />
                </div>
                <div className="flex gap-1.5">
                  <SkeletonBlock className="h-[22px] w-16 rounded-pill" />
                  <SkeletonBlock className="h-[22px] w-16 rounded-pill" />
                </div>
                <SkeletonBar className="mt-auto h-2.5 w-14 self-end" />
              </div>
            ))}
          </div>
        </div>
      </LoaderFrame>
    </div>
  )
}
