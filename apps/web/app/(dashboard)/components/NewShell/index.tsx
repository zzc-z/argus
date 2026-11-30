'use client'

import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

import { AppShell } from '@/components/shell'
import type { RecentThread } from '@/components/shell'
import { deleteReports, fetchReports, type ReportSummaryV } from '@/lib/api/reports'
import { fetchLatestRun, type LatestRunV } from '@/lib/api/research'
import { useUser } from '@/lib/auth'
import { notifyReportsChanged, subscribeReportsChanged } from '@/lib/research/events'
import { usePinnedThreads } from '@/lib/research/pins'
import { groupThreads, readableQuestion, splitQuestion } from '@/lib/research/threads'

/**
 * 新外壳的 client 包装层。
 *
 * 为什么单独一层：`AppShell` 是 client 组件（侧边栏要 `usePathname`），
 * 而 `(dashboard)/layout.tsx` 要保持 Server Component。所以中间夹这一层
 * client 组件，布局本身仍是 server。
 *
 * 「最近研究」在这里取数，两条来源：
 *
 * - `GET /api/v1/reports` —— 已落盘的历史报告，按原问题归成会话（`groupThreads`）。
 * - `GET /api/v1/research/runs/latest` —— **正在进行**的那一轮。它在服务端
 *   内存里（未落盘），所以不在报告列表里；这条要在最上面显示且带绿点。
 *
 * 两个来源可能指向同一轮研究（跑完但还没落盘完），此时只显示一条。
 *
 * 换页、或别处删了会话（`notifyReportsChanged`）时重拉。
 *
 * 置顶（`usePinnedThreads`，先存浏览器本地）在这里叠上去：置顶的排在正在跑的那条之后、
 * 其余会话之前。只能置顶最近 30 份报告里出现的会话——更早的不在这份列表里。
 */
export function NewShell({ children }: { children: React.ReactNode }) {
  const [threads, setThreads] = useState<RecentThread[]>([])
  const [reloadKey, setReloadKey] = useState(0)
  const pathname = usePathname()
  const router = useRouter()
  const { user } = useUser()
  const { pinned, togglePin } = usePinnedThreads(user?.id)

  useEffect(() => subscribeReportsChanged(() => setReloadKey((k) => k + 1)), [])

  useEffect(() => {
    const controller = new AbortController()

    async function load() {
      try {
        const [reports, latestRun] = await Promise.all([
          fetchReports({ limit: RECENT_LIMIT }, controller.signal),
          fetchLatestRun(controller.signal),
        ])
        if (controller.signal.aborted) return
        setThreads(toThreads(reports.items, latestRun))
      } catch {
        // 侧边栏的最近研究取不到不影响主流程——空列表即可。
        // 刻意不报错：这是装饰性信息，报错会打扰用户。
      }
    }

    void load()
    return () => controller.abort()
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- pathname / reloadKey 是有意的重拉触发器：换页后、别处删了会话后都要刷新
  }, [pathname, reloadKey])

  const handleDelete = async (ids: number[]): Promise<boolean> => {
    const failed = await deleteReports(ids)
    notifyReportsChanged()
    // 正在看的那份被删了：留在原地只会看到「报告加载失败」，带用户回研究页。
    if (ids.some((id) => pathname === `/report/${id}`)) router.push('/explore')
    return failed === 0
  }

  return (
    <AppShell recentThreads={withPins(threads, pinned)} onDeleteReports={handleDelete} onTogglePin={togglePin}>
      {children}
    </AppShell>
  )
}

/**
 * 标出置顶并重排：正在跑的那条始终最上面；置顶的按置顶先后（新置顶的在前）；
 * 其余保持原顺序（最新在前）。
 */
function withPins(threads: RecentThread[], pinned: readonly string[]): RecentThread[] {
  const order = new Map(pinned.map((key, i) => [key, i]))
  const rank = (t: RecentThread) => (t.running ? -1 : (order.get(t.key) ?? 0))
  const marked = threads.map((t) => ({ ...t, pinned: !t.running && order.has(t.key) }))
  const top = marked.filter((t) => t.running || t.pinned).toSorted((a, b) => rank(a) - rank(b))
  return [...top, ...marked.filter((t) => !t.running && !t.pinned)]
}

/** 最近研究取多少份报告（归组后会话数可能更少）。列表区域自己滚动。 */
const RECENT_LIMIT = 30

/**
 * 报告 → 侧边栏会话。
 *
 * **只有真在跑的才标绿点**。runs/latest 返回的是「最近一轮」，它刚跑完时还在
 * 内存里（TTL 30 分钟）——后端的 running 字段才区分「还在跑」与「已结束」。
 * 正在跑的那条已经在最上面了，报告列表里同一问题的那份不再重复显示。
 */
function toThreads(reports: ReportSummaryV[], latestRun: LatestRunV | null): RecentThread[] {
  const runningQuestion = latestRun?.running ? latestRun.question : undefined
  const settled = runningQuestion ? reports.filter((r) => r.question !== runningQuestion) : reports
  const threads: RecentThread[] = groupThreads(settled).map((thread) => ({
    key: thread.key,
    title: thread.root,
    href: `/report/${thread.rounds[0]?.report.id ?? ''}`,
    rounds: thread.rounds.map((round) => ({
      id: round.report.id,
      href: `/report/${round.report.id}`,
      title: round.title,
      followUp: round.followUp,
      fullTitle: readableQuestion(round.report.question),
    })),
  }))
  if (!runningQuestion) return threads
  const { root, followUp } = splitQuestion(runningQuestion)
  return [{ key: 'running', title: followUp ?? root, href: '/explore', running: true, rounds: [] }, ...threads]
}
