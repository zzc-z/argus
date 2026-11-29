'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'

import { AppShell } from '@/components/shell'
import type { RecentResearch } from '@/components/shell'
import { API_BASE } from '@/lib/api/client'
import { fetchReports } from '@/lib/api/reports'

/**
 * 新外壳的 client 包装层。
 *
 * 为什么单独一层：`AppShell` 是 client 组件（侧边栏要 `usePathname`），
 * 而 `(dashboard)/layout.tsx` 要保持 Server Component。所以中间夹这一层
 * client 组件，布局本身仍是 server。
 *
 * 「最近研究」列表在这里取数，两条来源：
 *
 * - `GET /api/v1/reports` —— 已落盘的历史报告。
 * - `GET /api/v1/research/runs/latest` —— **正在进行**的那一轮。它在服务端
 *   内存里（未落盘），所以不在报告列表里；这条要在最上面显示且带绿点。
 *
 * 两个来源可能指向同一轮研究（跑完但还没落盘完），此时只显示一条。
 */
export function NewShell({ children }: { children: React.ReactNode }) {
  const [recent, setRecent] = useState<RecentResearch[]>([])
  // 换页时重拉：刚跑完的研究落盘后，回到列表要能看到它。
  const pathname = usePathname()

  useEffect(() => {
    const controller = new AbortController()

    async function load() {
      try {
        const [reports, latestRun] = await Promise.all([
          fetchReports({ limit: RECENT_LIMIT }, controller.signal),
          // **必须走 API_BASE**：前端在 3000 端口，后端在 8000，
          // 相对 URL 会打到 Next 服务器（没有 proxy）→ 404，
          // 「正在跑的研究」就永远不显示。与 useRunSession 用同一个地址。
          fetch(`${API_BASE}/api/v1/research/runs/latest`, {
            credentials: 'include',
            cache: 'no-store',
            signal: controller.signal,
          })
            .then(
              (r) =>
                r.ok
                  ? (r.json() as Promise<{
                      run_id?: string
                      question?: string
                      running?: boolean
                    }>)
                  : null,
            )
            .catch(() => null),
        ])

        const items: RecentResearch[] = []

        // **只有真在跑的才标绿点**。runs/latest 返回的是「最近一轮」，
        // 它刚跑完时还在内存里（TTL 30 分钟）——后端的 running 字段
        // 才区分「还在跑」与「已结束」。不区分的话同一条研究会出现两次：
        // 一条带绿点说在跑，一条是普通报告链接。
        if (latestRun?.running && latestRun.question) {
          items.push({
            href: '/explore',
            ...titleOf(latestRun.question),
            running: true,
          })
        }

        for (const r of reports.items) {
          // 正在跑的那条已经在上面了，别重复显示。
          if (latestRun?.running && r.question === latestRun.question) continue
          items.push({ href: `/report/${r.id}`, ...titleOf(r.question) })
        }

        setRecent(items.slice(0, RECENT_LIMIT))
      } catch {
        // 侧边栏的最近研究取不到不影响主流程——空列表即可。
        // 刻意不报错：这是装饰性信息，报错会打扰用户。
      }
    }

    void load()
    return () => controller.abort()
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- pathname 是有意的重拉触发器：换页后，刚落盘的研究要出现在列表里
  }, [pathname])

  return <AppShell recentResearch={recent}>{children}</AppShell>
}

/** 最近研究取多少条。列表区域自己滚动（参考 Kimi 的「对话」区），不必卡在 3、4 条。 */
const RECENT_LIMIT = 20

/** 报告页「继续追问」拼出来的问题：`原问题\n\n追问：…`（可能追问多轮）。 */
const FOLLOW_UP_MARK = '\n\n追问：'

/**
 * 侧边栏显示的标题。
 *
 * 追问轮的 question 以原问题开头，截断后几条看起来一模一样——显示最后一轮
 * 追问的内容并标上「追问」，完整文本留给读屏与悬停。
 */
function titleOf(question: string): Pick<RecentResearch, 'title' | 'fullTitle' | 'followUp'> {
  const at = question.lastIndexOf(FOLLOW_UP_MARK)
  if (at === -1) return { title: question }
  return {
    title: question.slice(at + FOLLOW_UP_MARK.length).trim() || question,
    fullTitle: question.replaceAll(FOLLOW_UP_MARK, '，追问：'),
    followUp: true,
  }
}
