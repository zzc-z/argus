'use client'

import { useTranslations } from 'use-intl'

import { LoaderFrame, SkeletonBar, SkeletonBlock, SkeletonToolbar } from '@/components/argus'

/**
 * 资料库的加载骨架。
 *
 * **几何照真实页面逐项对齐**（`library/page.tsx` 的 `LibraryBody` 与 `LibraryRow`）：
 * 带搜索框和「添加资料」的工具栏 → `px-10 pt-2.5`、最宽 1080px →
 * 筛选条（32px 高）→ 14px 下的白底列表卡（p-1）；每行与真行同一套七列网格、
 * `px-2.5 py-[11px]`：勾选位 / 文件图标 / 标题 + 元信息两行 / 引用 / 状态 / 时间 / 展开键。
 *
 * 真实行高 66px（实测 2026-11-30）：11 + 内容块 44 + 11；
 * 内容块 44 = 标题行 21 + 4 下边距 + 元信息行 19。骨架按同样的数画，数据到达时列表不跳。
 */
const GRID_COLUMNS = 'grid-cols-[26px_30px_minmax(0,1fr)_260px_140px_64px_30px]'
const ROWS = ['w-[46%]', 'w-[62%]', 'w-[38%]', 'w-[55%]', 'w-[48%]', 'w-[70%]'] as const

/** 整页：工具栏 + 页面框 + 筛选条与列表。给 `loading.tsx` 与 AuthGuard 用。 */
export function LibrarySkeleton() {
  const t = useTranslations('library.page')
  return (
    <div className="flex min-h-full flex-col">
      <SkeletonToolbar title={t('title')} search={t('searchPlaceholder')} add />
      <div className="px-10 pt-2.5 pb-8">
        <div className="mx-auto w-full max-w-[1080px]">
          <LibraryListSkeleton withFilters />
        </div>
      </div>
    </div>
  )
}

/**
 * 筛选条（可选）+ 列表卡。页面加载分支里真筛选条已经在上面，只要列表卡：不传 `withFilters`。
 * 筛选条放在同一个 `LoaderFrame` 里，整页时只有一处播报、一起淡入。
 */
export function LibraryListSkeleton({ withFilters = false }: { withFilters?: boolean }) {
  const t = useTranslations('library.page')
  return (
    <LoaderFrame label={t('loading')}>
          {withFilters ? (
            <div className="flex items-center gap-2.5">
              <SkeletonBlock className="h-8 w-[300px] rounded-[9px]" />
              <SkeletonBlock className="h-[30px] w-[104px]" />
              <SkeletonBlock className="h-[30px] w-[88px]" />
              <span className="flex-1" />
              <SkeletonBar className="h-2.5 w-44" />
            </div>
          ) : null}
          <div className="mt-3.5 rounded-card bg-surface p-1 shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-list)]">
            {ROWS.map((w) => (
              <div
                key={w}
                className={`grid ${GRID_COLUMNS} items-center gap-x-2.5 border-t-[0.5px] border-divider px-2.5 py-[11px] first:border-t-0`}
              >
                <span />
                <SkeletonBlock className="h-[30px] w-[30px]" />
                <div className="min-w-0">
                  <div className="flex h-[21px] items-center gap-2">
                    <SkeletonBar className={`h-3.5 ${w}`} />
                    <SkeletonBlock className="h-5 w-14 rounded-pill" />
                  </div>
                  <div className="mt-1 flex h-[19px] items-center gap-2">
                    <SkeletonBar className="h-2.5 w-32" />
                    <SkeletonBlock className="h-[19px] w-16 rounded-pill" />
                  </div>
                </div>
                <SkeletonBar className="h-2.5 w-24" />
                <SkeletonBlock className="h-5 w-16 rounded-pill" />
                <SkeletonBar className="h-2.5 w-11" />
                <span />
              </div>
            ))}
          </div>
    </LoaderFrame>
  )
}
