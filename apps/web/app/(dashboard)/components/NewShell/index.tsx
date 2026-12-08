'use client'

import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'

import { AppShell } from '@/components/shell'
import type { RecentThread } from '@/components/shell'
import {
  deleteReports,
  fetchReports,
  pinReport,
  renameReport,
  unpinReport,
  type ReportSummaryV,
} from '@/lib/api/reports'
import { fetchLatestRun, type LatestRunV } from '@/lib/api/research'
import { useUser } from '@/lib/auth'
import { notifyReportsChanged, subscribeReportsChanged } from '@/lib/research/events'
import { clearLocalPins, readLocalPins } from '@/lib/research/pins'
import { groupThreads, readableQuestion, rootQuestionOf, splitQuestion } from '@/lib/research/threads'

/**
 * 新外壳的 client 包装层。
 *
 * 为什么单独一层：`AppShell` 是 client 组件（侧边栏要 `usePathname`），
 * 而 `(dashboard)/layout.tsx` 要保持 Server Component。所以中间夹这一层
 * client 组件，布局本身仍是 server。
 *
 * 「最近研究」在这里取数，两条来源：
 *
 * - `GET /api/v1/reports` —— 已落盘的历史报告，按 `parent_report_id` 归成会话
 *   （`groupThreads`）。
 * - `GET /api/v1/research/runs/latest` —— **正在进行**的那一轮。它在服务端
 *   内存里（未落盘），所以不在报告列表里；这条要在最上面显示且带绿点。
 *
 * 两个来源可能指向同一轮研究（跑完但还没落盘完），此时只显示一条。
 *
 * 首次挂载拉一次；之后换页时只在离开 `/explore`、或侧边栏有进行中的研究时重拉；
 * 别处删改置顶了会话（`notifyReportsChanged`）时也重拉。
 *
 * 置顶记在后端的 `pinned_at` 上（BE-8）：置顶的排在正在跑的那条之后、
 * 其余会话之前，组间按置顶时间倒序。旧的本地方置顶在首次加载时迁过去
 * （见 `migrateLocalPins`）。
 */
export function NewShell({ children }: { children: React.ReactNode }) {
  const [threads, setThreads] = useState<RecentThread[]>([])
  const [reloadKey, setReloadKey] = useState(0)
  const pathname = usePathname()
  const router = useRouter()
  const { user } = useUser()
  /**
   * 当前用户的 id（用户信息还没取到时是 undefined）。
   *
   * **为什么单独取 id 而不是直接用 `user`**：`user` 是 `useUser()` 返回的
   * 对象，`updateProfile` 之后它是**新引用**（`setUser(updated)`）——
   * 拿它当 effect 依赖，改一次显示名就会重跑整个 effect、重发一轮请求。
   * id 才是稳定的（只有换账号才变）。
   */
  const userId = user?.id
  /** 迁移只做一次（用 ref 记，不放 state——它不参与渲染）。 */
  const migratedRef = useRef(false)

  // 换页不再无条件重拉（会和目标页的请求抢后端）。换页时只在两种情况重拉：
  // 离开 /explore（研究在那里开始 / 结束）；或侧边栏当前有进行中的研究——它可能在
  // 后台跑完了，换页顺带刷新绿点与新报告。删除、改名、置顶走 `notifyReportsChanged`。
  // 上一个路径记在 state 里、渲染期比较：React 官方的「随 props 调整 state」写法，
  // 不用 Effect 里 setState，也不在渲染里读写 ref。
  const [prevPathname, setPrevPathname] = useState(pathname)
  if (pathname !== prevPathname) {
    setPrevPathname(pathname)
    const leftExplore = prevPathname === EXPLORE_PATH && pathname !== EXPLORE_PATH
    if (leftExplore || threads.some((t) => t.running)) setReloadKey((k) => k + 1)
  }

  useEffect(() => subscribeReportsChanged(() => setReloadKey((k) => k + 1)), [])

  useEffect(() => {
    const controller = new AbortController()

    async function load() {
      try {
        const [reports, pinned, latestRun] = await Promise.all([
          fetchReports({ limit: RECENT_LIMIT }, controller.signal),
          // **置顶的会话要单独拉**：最近研究只取 30 份，用户置顶的那份
          // 可能是 80 份之前的老报告——不在这一页里，置顶就等于「从侧边栏
          // 消失了」，看起来像置顶失败。
          fetchReports({ pinned: true, limit: MAX_PAGE_SIZE }, controller.signal),
          fetchLatestRun(controller.signal),
        ])
        if (controller.signal.aborted) return
        setThreads(toThreads(mergePinned(reports.items, pinned.items), latestRun))
        // 旧的本地方置顶 → 后端。只在拿到用户 id 后做，且只做一次。
        if (userId !== undefined && !migratedRef.current) {
          migratedRef.current = true
          void migrateLocalPins(userId, reports.items)
        }
      } catch {
        // 侧边栏的最近研究取不到不影响主流程——空列表即可。
        // 刻意不报错：这是装饰性信息，报错会打扰用户。
      }
    }

    void load()
    return () => controller.abort()
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- reloadKey 是有意的重拉触发器：离开 /explore、别处删改置顶会话后都要刷新
  }, [reloadKey, userId])

  const handleDelete = async (ids: number[]): Promise<boolean> => {
    const failed = await deleteReports(ids)
    notifyReportsChanged()
    // 正在看的那份被删了：留在原地只会看到「报告加载失败」，带用户回研究页。
    if (ids.some((id) => pathname === `/report/${id}`)) router.push('/explore')
    return failed === 0
  }

  /** 改名。成功后才通知各处重拉。 */
  const handleRename = renameReportAndNotify

  /** 置顶 / 取消置顶。置顶记在**根报告**上。 */
  const handleTogglePin = async (reportId: number): Promise<void> => {
    const thread = threads.find((t) => t.rootReportId === reportId)
    const pinned = thread?.pinned ?? false
    try {
      await (pinned ? unpinReport(reportId) : pinReport(reportId))
    } catch {
      // 置顶失败：界面不变（下次重拉还是原样）。不弹窗打断用户。
      return
    }
    notifyReportsChanged()
  }

  return (
    <AppShell
      recentThreads={threads}
      onDeleteReports={handleDelete}
      onTogglePin={handleTogglePin}
      onRenameReport={handleRename}
    >
      {children}
    </AppShell>
  )
}

/**
 * 改标题并通知各处重拉。
 *
 * 失败返回 false（不抛）——调用方（操作菜单）据此把输入框留着并提示。
 */
async function renameReportAndNotify(reportId: number, title: string): Promise<boolean> {
  try {
    await renameReport(reportId, title)
  } catch {
    // 失败由调用方提示，这里不重复报。
    return false
  }
  notifyReportsChanged()
  return true
}

/**
 * 把旧的本地方置顶迁到后端。
 *
 * 旧值是**原问题文本**（`lib/research/pins.ts`），后端的置顶记在**报告**上，
 * 所以要靠文本找回对应的**根报告**。找不到就跳过——不瞎猜。
 *
 * 侧边栏只加载最近 30 份报告，被置顶的会话可能更早——所以先在已加载的
 * 报告里找，找不到的再按关键词问一次后端（BE-2 的 `q`）。
 *
 * 迁移**幂等**：`pinReport` 本身幂等，重复调用无害。
 * 失败**不清本地键**——先清本地再置顶，中途失败用户的置顶信息就永久丢了。
 */
async function migrateLocalPins(userId: number, reports: readonly ReportSummaryV[]): Promise<void> {
  const local = readLocalPins(userId)
  if (local.length === 0) return
  const roots = reports.filter((r) => r.parent_report_id === null)
  const found = new Map<string, number>()
  const missing: string[] = []
  for (const key of local) {
    const report = roots.find((r) => rootQuestionOf(r) === key)
    if (report) found.set(key, report.id)
    else missing.push(key)
  }
  // 已加载的报告里没有的，按关键词问后端要一次（并发，别一条条等）。
  const searched = await Promise.all(missing.map((key) => findRootByQuestion(key)))
  const extra = missing.flatMap((key, i) => {
    const id = searched[i]
    return id != null ? [[key, id] as const] : []
  })
  for (const [key, id] of extra) found.set(key, id)
  if (found.size === 0) return
  const results = await Promise.allSettled([...found.values()].map((id) => pinReport(id)))
  const allPinned = results.every((r) => r.status === 'fulfilled')
  // 只有「每条本地键都找到了报告」且「置顶全部成功」才清本地键。
  // 有键没匹配上就留着——下次加载还能再迁一遍（幂等）。
  if (!allPinned || found.size !== local.length) return
  clearLocalPins(userId)
  // 让侧边栏按后端的置顶状态重排一次。
  notifyReportsChanged()
}

/** 研究页路径：研究在这里开始 / 结束，离开它时侧边栏要刷新。 */
const EXPLORE_PATH = '/explore'

/** 后端搜索关键词的长度上限（`apps/api/app/gateway/reports.py` 的 `MAX_SEARCH_LENGTH`）。 */
const MAX_SEARCH_LENGTH = 100

/**
 * 按原问题文本找根报告的 id。
 *
 * 走后端搜索（BE-2 的 `q`），再按「原问题文本完全相等 + 是根」筛一遍——
 * 搜索是包含匹配，追问轮的问题里也含原问题文本，不能直接当根。
 */
async function findRootByQuestion(key: string): Promise<number | null> {
  // 超过后端上限就搜不了（会被 422 挡掉）。跳过这一条，不猜。
  if (key.length === 0 || key.length > MAX_SEARCH_LENGTH) return null
  try {
    const page = await fetchReports({ q: key, limit: MAX_PAGE_SIZE })
    const match = page.items.find((r) => r.parent_report_id === null && rootQuestionOf(r) === key)
    return match?.id ?? null
  } catch {
    // 搜不到就跳过这一条——不猜、不清本地键。
    return null
  }
}

/** 单页条数上限（与后端的 `MAX_PAGE_SIZE` 一致）。 */
const MAX_PAGE_SIZE = 100

/** 最近研究取多少份报告（归组后会话数可能更少）。列表区域自己滚动。 */
const RECENT_LIMIT = 30

/**
 * 把置顶的报告并进最近研究，按 id 去重。
 *
 * **为什么要单独拉置顶**：最近研究只取 30 份，用户置顶的那份可能是
 * 80 份之前的老报告——不在这一页里。少了这一步，置顶之后那条会话会
 * 从侧边栏**消失**（既看不到它、也没有图钉），看着像置顶没生效。
 *
 * 置顶的那份放在前面：``sortThreads`` 会按置顶时间重排，但归组需要
 * 它在场——先到先得，组是按第一条遇到的报告定的根。
 */
function mergePinned(reports: ReportSummaryV[], pinned: ReportSummaryV[]): ReportSummaryV[] {
  if (pinned.length === 0) return reports
  const seen = new Set(reports.map((r) => r.id))
  const extra = pinned.filter((r) => !seen.has(r.id))
  return extra.length === 0 ? reports : [...extra, ...reports]
}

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
  const threads: RecentThread[] = groupThreads(settled).map((thread) => {
    const root = thread.rootReport
    // 置顶记在根报告上：组的置顶状态 = 根报告的 `pinned_at`。
    return {
      key: thread.key,
      title: thread.root,
      href: `/report/${thread.rounds[0]?.report.id ?? ''}`,
      rootReportId: root?.id,
      pinned: root ? root.pinned_at !== null : false,
      pinnedAt: root?.pinned_at ?? undefined,
      // `groupThreads` 保证组内新的在前，第 0 轮就是最新一轮。
      latestAt: thread.rounds[0]?.report.created_at,
      rounds: thread.rounds.map((round) => ({
        id: round.report.id,
        href: `/report/${round.report.id}`,
        title: round.title,
        followUp: round.followUp,
        // 读屏用的完整问题：用户改过标题就用标题，否则用原问题（追问标记换成逗号）。
        fullTitle: round.report.title ?? readableQuestion(round.report.question),
      })),
    }
  })
  if (!runningQuestion) return sortThreads(threads)
  const { root, followUp } = splitQuestion(runningQuestion)
  // 必须带 run id：地址栏没有 run id 的 `/explore` 是空白的新研究（见 `useRunSession`）。
  const href = latestRun?.run_id ? `/explore?run=${encodeURIComponent(latestRun.run_id)}` : '/explore'
  return sortThreads([
    { key: 'running', title: followUp ?? root, href, running: true, rounds: [] },
    ...threads,
  ])
}

/**
 * 排序：正在跑的那条最上面；然后是置顶的（按置顶时间倒序，新置顶的在前）；
 * 其余保持原顺序（最新在前）。
 *
 * 置顶时间在**根报告**上。组内各轮的时间不参与排序——会话是按「置顶的那一刻」
 * 排的，不是按组里最新一轮。
 */
function sortThreads(threads: RecentThread[]): RecentThread[] {
  const running = threads.filter((t) => t.running)
  const pinned = threads
    .filter((t) => !t.running && t.pinned)
    .toSorted((a, b) => pinnedTime(b) - pinnedTime(a))
  const rest = threads.filter((t) => !t.running && !t.pinned)
  return [...running, ...pinned, ...rest]
}

/** 置顶时间（ISO）→ 毫秒。认不出来的当 0（排最后，不让 NaN 污染比较结果）。 */
function pinnedTime(thread: RecentThread): number {
  const t = thread.pinnedAt ? Date.parse(thread.pinnedAt) : 0
  return Number.isNaN(t) ? 0 : t
}
