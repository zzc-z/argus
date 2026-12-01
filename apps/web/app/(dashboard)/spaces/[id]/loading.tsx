import { SpaceDetailSkeleton } from '../components/SpaceDetailSkeleton'

/**
 * 单个空间的切换占位。没有这一层时，从列表进空间会落到 `spaces/loading.tsx`
 * 那份「卡片网格」骨架上，与两栏的详情版式对不上。
 */
export default function Loading() {
  return <SpaceDetailSkeleton />
}
