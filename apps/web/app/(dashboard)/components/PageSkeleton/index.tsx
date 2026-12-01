'use client'

import { useTranslations } from 'use-intl'

import { ExploreSkeleton } from '@/app/(dashboard)/explore/components/ExploreSkeleton'
import { GraphSkeleton } from '@/app/(dashboard)/graph/components/GraphSkeleton'
import { LibrarySkeleton } from '@/app/(dashboard)/library/components/LibrarySkeleton'
import { OverviewPageSkeleton } from '@/app/(dashboard)/overview/components/OverviewPageSkeleton'
import { ReportSkeleton } from '@/app/(dashboard)/report/[id]/components/ReportSkeleton'
import { ReportsSkeleton } from '@/app/(dashboard)/reports/components/ReportsSkeleton'
import { SettingsSkeleton } from '@/app/(dashboard)/settings/components/SettingsSkeleton'
import { SpaceDetailSkeleton } from '@/app/(dashboard)/spaces/components/SpaceDetailSkeleton'
import { SpacesSkeleton } from '@/app/(dashboard)/spaces/components/SpacesSkeleton'
import { LoaderFrame, SkeletonBlock, SkeletonToolbar } from '@/components/argus'

/**
 * 路径 → 该页的专属骨架（与各页 loading.tsx 用的是同一份）。
 *
 * 给 AuthGuard 的首次加载占位用：登录态确认前路由的 loading.tsx 还没机会出场，
 * 这里按当前路径挑出同一份骨架，首次进入与路由切换看到的是同一个版式。
 * 只认改版页；其余路径（旧页、404）回落到工具栏轮廓 + 一块通用占位。
 */
export function PageSkeleton({ pathname }: { pathname: string }) {
  const t = useTranslations('shell')
  const [, first = '', second] = pathname.split('/')
  switch (first) {
    case 'explore':
      return <ExploreSkeleton />
    case 'report':
      return <ReportSkeleton />
    case 'reports':
      return <ReportsSkeleton />
    case 'library':
      return <LibrarySkeleton />
    case 'settings':
      return <SettingsSkeleton />
    case 'spaces':
      return second ? <SpaceDetailSkeleton /> : <SpacesSkeleton />
    case 'graph':
      return <GraphSkeleton />
    case 'overview':
      return <OverviewPageSkeleton />
    default:
      return (
        <>
          <SkeletonToolbar />
          <LoaderFrame label={t('pageLoading')} className="px-12 pt-6">
            <SkeletonBlock className="mx-auto h-48 max-w-[760px] rounded-card" />
          </LoaderFrame>
        </>
      )
  }
}
