'use client'

/**
 * 研究记录 —— `/reports`。
 *
 * 统一管理全部研究会话：按日期分段（今天 / 昨天 / 最近 7 天 / 按月），同一问题
 * 的多轮追问归成一组（`lib/research/threads.ts`），每组可展开看各轮；
 * 悬停露出「⋯」删除（重命名后端未就绪，菜单里标「即将支持」）。
 *
 * 设计稿没画这一页，按改版页的设计语言做（列表卡片与资料库同一套）。
 *
 * 后端缺口（见 `docs/TODO-backend.md`）：
 * - BE-2 搜索：后端列表还不支持关键词，搜索只在**已加载的记录**里找，页面上写明
 * - BE-3 追问关联：归组靠问题文本推测
 */

import type { Route } from 'next'
import Link from 'next/link'
import { m } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

import { NoHit } from '@/components/argus'
import { Toolbar } from '@/components/shell'
import { ApiError } from '@/lib/api/client'
import { deleteReports, fetchReports, type ReportSummaryV } from '@/lib/api/reports'
import { staggerContainer } from '@/lib/motion'
import { notifyReportsChanged, subscribeReportsChanged } from '@/lib/research/events'
import { groupThreads, type ResearchThread } from '@/lib/research/threads'

import { RecordThread } from './components/RecordThread'
import { groupByBucket } from './lib/dates'

/** 一页取多少份。会话多了点「加载更多」。 */
const PAGE_SIZE = 50

/** 列表卡片：发丝线 + 1px 浮起写进一个 shadow 值（与资料库列表同一套）。 */
const LIST_CARD =
  'm-0 list-none rounded-card bg-surface p-1 shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-list)]'

export default function ReportsPage() {
  const [reports, setReports] = useState<ReportSummaryV[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  /** 请求序号：首屏、刷新、加载更多都写 `reports`，只认最新一次发出的请求。 */
  const seqRef = useRef(0)

  // 别处（侧边栏）删了会话，这里也重拉。
  useEffect(() => subscribeReportsChanged(() => setReloadKey((k) => k + 1)), [])

  useEffect(() => {
    const controller = new AbortController()
    let cancelled = false
    seqRef.current += 1
    const seq = seqRef.current
    const load = async () => {
      try {
        const page = await fetchReports({ limit: PAGE_SIZE, offset: 0 }, controller.signal)
        if (cancelled || seq !== seqRef.current) return
        setReports(page.items)
        setTotal(page.total)
        setErrorText(null)
      } catch (err) {
        if (cancelled || seq !== seqRef.current) return
        // 401 由布局层的 AuthGuard 处理（换成登录入口），这里不重复报。
        if (!(err instanceof ApiError && err.status === 401)) {
          setErrorText(err instanceof Error ? err.message : '加载研究记录失败')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
      controller.abort()
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- reloadKey 是有意的重拉触发器：删了会话之后要刷新
  }, [reloadKey])

  const loadMore = async () => {
    seqRef.current += 1
    const seq = seqRef.current
    setLoadingMore(true)
    try {
      const page = await fetchReports({ limit: PAGE_SIZE, offset: reports.length })
      if (seq !== seqRef.current) return
      // 加载期间有删除时偏移会错开，按 id 去重，避免同一份出现两次。
      setReports((prev) => {
        const seen = new Set(prev.map((r) => r.id))
        return [...prev, ...page.items.filter((r) => !seen.has(r.id))]
      })
      setTotal(page.total)
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : '加载更多失败')
    } finally {
      setLoadingMore(false)
    }
  }

  const keyword = query.trim().toLowerCase()
  const matched = keyword ? reports.filter((r) => r.question.toLowerCase().includes(keyword)) : reports
  const threads = groupThreads(matched)
  const hasMore = reports.length < total

  return (
    <div className="flex min-h-full flex-col">
      <Toolbar title="研究记录" search searchPlaceholder="搜索研究记录" onSearch={setQuery} />

      <div className="px-10 pt-2.5 pb-12">
        <div className="mx-auto w-full max-w-[880px]">
          <Summary loading={loading} total={total} loaded={reports.length} keyword={keyword} />

          {errorText ? (
            <p role="alert" className="mt-3 mb-0 text-[12.5px] text-caution">
              {errorText}
            </p>
          ) : null}

          <Body
            loading={loading}
            empty={!loading && reports.length === 0 && !errorText}
            threads={threads}
            keyword={keyword}
            onDelete={deleteAndNotify}
          />

          {hasMore && !loading ? (
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                onClick={() => {
                  void loadMore()
                }}
                disabled={loadingMore}
                className="h-8 rounded-pill bg-toolbar-pill px-4 text-[13px] text-control shadow-toolbar-pill transition-opacity hover:opacity-85 disabled:opacity-60"
              >
                {loadingMore ? '正在加载…' : `加载更多（还有 ${total - reports.length} 条）`}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

/** 删除会话并通知侧边栏；本页也订阅了这个通知，会一起重拉。返回 true = 全部删掉。 */
async function deleteAndNotify(ids: number[]): Promise<boolean> {
  const failed = await deleteReports(ids)
  notifyReportsChanged()
  return failed === 0
}

/** 顶部一行：总数；搜索时说明只在已加载的记录里找（后端搜索未就绪，BE-2）。 */
function Summary({ loading, total, loaded, keyword }: { loading: boolean; total: number; loaded: number; keyword: string }) {
  if (loading) return null
  return (
    <p className="m-0 flex items-center gap-2 px-1 pb-2 text-[12.5px] text-body-secondary">
      <span>共 {total} 次研究</span>
      {keyword && loaded < total ? (
        <span className="text-body-tertiary">搜索只在已加载的 {loaded} 条里查找，全量搜索即将支持</span>
      ) : null}
    </p>
  )
}

function Body({
  loading,
  empty,
  threads,
  keyword,
  onDelete,
}: {
  loading: boolean
  empty: boolean
  threads: ResearchThread[]
  keyword: string
  onDelete: (ids: number[]) => Promise<boolean>
}) {
  if (loading) {
    return <p className="mt-16 text-center text-[13px] text-body-secondary">正在加载研究记录…</p>
  }
  if (empty) return <EmptyState />
  if (threads.length === 0 && keyword) {
    return (
      <div className="mt-[90px]">
        <NoHit title={`没有找到包含「${keyword}」的研究`} hint="换个关键词试试。" />
      </div>
    )
  }
  const sections = groupByBucket(threads, (t) => t.rounds[0]?.report.created_at ?? '')
  return (
    <div className="flex flex-col gap-5">
      {sections.map((section) => (
        <section key={section.bucket} aria-label={section.bucket}>
          <h2 className="m-0 px-1 pb-1.5 text-[12px] font-semibold text-body-tertiary">{section.bucket}</h2>
          <m.ol variants={staggerContainer} initial="hidden" animate="visible" className={LIST_CARD}>
            {section.items.map((thread) => (
              <RecordThread key={thread.key} thread={thread} onDelete={onDelete} />
            ))}
          </m.ol>
        </section>
      ))}
    </div>
  )
}

function EmptyState() {
  return (
    <div className="mt-16 flex flex-col items-center text-center">
      <p className="m-0 text-[17px] font-semibold text-title">还没有研究记录</p>
      <p className="mt-1.5 mb-0 text-[13px] text-body-secondary">每次研究完成后都会出现在这里，可以随时回来查看和追问。</p>
      <Link
        href={'/explore' as Route}
        className="mt-5 flex h-9 items-center rounded-pill bg-btn-primary px-4 text-[13.5px] font-medium text-btn-primary-text no-underline shadow-btn-primary"
      >
        开始一次研究
      </Link>
    </div>
  )
}
