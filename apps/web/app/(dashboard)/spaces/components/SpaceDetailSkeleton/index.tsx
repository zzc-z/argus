'use client'

import { useTranslations } from 'use-intl'

import { LoaderFrame, SkeletonBar, SkeletonBlock, SkeletonToolbar } from '@/components/argus'

/**
 * 单个研究空间（`/spaces/[id]`）的加载骨架。
 *
 * 版式照 `spaces/[id]/page.tsx` 的 `SpaceDetail`：「研究空间 › 名称」工具栏 → `px-10 pt-1`、
 * 最宽 1120px 的两栏（左自适应 / 右 300px，间距 28px）。左：26px/36px 名称 + 一行说明 →
 * 玻璃输入框（上 18 下 22）→ 「研究 / 资料」标签条 → 白底列表卡；右：三张侧栏卡
 * （研究要求 / 资料 / 关系图）。空间名在加载时还不知道，画成一根条。
 *
 * 页面挂上后标题、输入框、侧栏是真的（空间存在本地），只有列表和侧栏「资料」卡在等数据：
 * 这两处用下面导出的 `SpaceRowsSkeleton` / `SpaceSourcesSkeleton`，与整页骨架画的是同一份。
 */
const ROWS = ['w-[58%]', 'w-[44%]', 'w-[62%]'] as const
const SOURCE_LINES = ['w-3/4', 'w-2/3', 'w-4/5'] as const
const CARD = 'rounded-card bg-surface shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-list)]'

/** 整页：工具栏 + 两栏。给 `loading.tsx` 与 AuthGuard 用。 */
export function SpaceDetailSkeleton() {
  const t = useTranslations('spaces.skeleton')
  return (
    <div className="flex min-h-full flex-col">
      <SkeletonToolbar />
      <LoaderFrame label={t('loadingSpaces')} className="px-10 pt-1 pb-12">
        <div className="mx-auto grid w-full max-w-[1120px] grid-cols-[minmax(0,1fr)_300px] items-start gap-7">
          <div className="min-w-0">
            <div className="mt-1.5 flex h-9 items-center">
              <SkeletonBar className="h-[22px] w-2/5" />
            </div>
            <div className="mt-1 flex h-[22px] items-center">
              <SkeletonBar className="w-3/5" />
            </div>
            <SkeletonBlock className="mt-[18px] mb-[22px] h-[100px] rounded-composer" />
            <div className="mb-2 flex h-10 items-end gap-6 border-b-[0.5px] border-divider px-3 pb-2.5">
              <SkeletonBar className="w-10" />
              <SkeletonBar className="w-10" />
            </div>
            <RowsCard />
          </div>
          <div className="flex flex-col gap-3.5">
            <div className={`${CARD} px-4 py-3.5`}>
              <SkeletonBar className="mb-3 w-16" />
              <div className="flex flex-col gap-2.5">
                <SkeletonBar className="w-full" />
                <SkeletonBar className="w-4/5" />
              </div>
            </div>
            <div className={`${CARD} px-4 py-3.5`}>
              <SkeletonBar className="mb-2 w-10" />
              <SourceLines />
            </div>
            <div className={`${CARD} px-4 py-3.5`}>
              <SkeletonBar className="mb-3 w-12" />
              <SkeletonBlock className="h-9 rounded-pill" />
            </div>
          </div>
        </div>
      </LoaderFrame>
    </div>
  )
}

/** 「研究 / 资料」标签下的列表卡（`SpaceTabs` 数据未到时）。 */
export function SpaceRowsSkeleton({ label }: { label: string }) {
  return (
    <LoaderFrame label={label}>
      <RowsCard />
    </LoaderFrame>
  )
}

/** 侧栏「资料」卡里的前几条（`SpaceSidebar` 数据未到时）。 */
export function SpaceSourcesSkeleton() {
  const t = useTranslations('spaces.skeleton')
  return (
    <LoaderFrame label={t('loadingSources')}>
      <SourceLines />
    </LoaderFrame>
  )
}

/** 行版式照 `SpaceTabs` 的 ROW：`px-3 py-2.5`，14px 标题 + 12px 统计，右侧 64px 时间。 */
function RowsCard() {
  return (
    <div className={`${CARD} p-1`}>
      {ROWS.map((w) => (
        <div key={w} className="flex items-center gap-3 border-t-[0.5px] border-divider px-3 py-2.5 first:border-t-0">
          <div className="min-w-0 flex-1">
            <div className="flex h-5 items-center">
              <SkeletonBar className={`h-3.5 ${w}`} />
            </div>
            <div className="mt-0.5 flex h-[18px] items-center">
              <SkeletonBar className="h-2.5 w-28" />
            </div>
          </div>
          <div className="flex w-16 shrink-0 justify-end">
            <SkeletonBar className="h-2.5 w-12" />
          </div>
        </div>
      ))}
    </div>
  )
}

/** 照侧栏资料行：`py-1.5`，文件图标 + 13px 名称。 */
function SourceLines() {
  return (
    <div className="flex flex-col">
      {SOURCE_LINES.map((w) => (
        <div key={w} className="flex items-center gap-[9px] py-1.5">
          <SkeletonBlock className="h-5 w-5 rounded-[5px]" />
          <SkeletonBar className={w} />
        </div>
      ))}
    </div>
  )
}
