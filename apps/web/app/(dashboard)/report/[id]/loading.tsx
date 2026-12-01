import { ReportSkeleton } from './components/ReportSkeleton'

/**
 * 报告页的切换占位。会话之间互点（/report/1 → /report/2）只换 [id]，
 * 需要这一层边界才能立刻切页。与页面内「报告还没到」的分支是同一份骨架。
 */
export default function Loading() {
  return <ReportSkeleton />
}
