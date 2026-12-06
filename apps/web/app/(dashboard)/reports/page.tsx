'use client'

/**
 * 研究记录 —— `/reports`。
 *
 * 统一管理全部研究会话：按日期分段（今天 / 昨天 / 最近 7 天 / 按月），同一问题
 * 的多轮追问归成一组（`lib/research/threads.ts`），每组可展开看各轮；
 * 悬停露出「⋯」（改名 / 删除）。
 *
 * 设计稿没画这一页，按改版页的设计语言做（列表卡片与资料库同一套）。
 *
 * 搜索走后端（BE-2）：`GET /api/v1/reports?q=…` 对标题与原问题做包含匹配，
 * `total` 是**匹配后**的总数。输入有 **300ms 防抖**——服务端搜索每敲一个键
 * 打一次请求太浪费。
 */

import type { Route } from 'next'
import Link from 'next/link'
import { m } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'use-intl'

import { NoHit } from '@/components/argus'
import { Toolbar } from '@/components/shell'
import { isUnauthorized } from '@/lib/api/client'
import { deleteReports, fetchReports, renameReport, type ReportSummaryV } from '@/lib/api/reports'
import { staggerContainer } from '@/lib/motion'
import { notifyReportsChanged, subscribeReportsChanged } from '@/lib/research/events'
import { groupThreads, type ResearchThread } from '@/lib/research/threads'

import { RecordThread } from './components/RecordThread'
import { ReportsSkeletonBody } from './components/ReportsSkeleton'
import { groupByBucket } from './lib/dates'

/** 一页取多少份。会话多了点「加载更多」。 */
const PAGE_SIZE = 50

/** 搜索的防抖间隔（毫秒）。 */
const SEARCH_DEBOUNCE_MS = 300

/** 列表卡片：发丝线 + 1px 浮起写进一个 shadow 值（与资料库列表同一套）。 */
const LIST_CARD =
  'm-0 list-none rounded-card bg-surface p-1 shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-list)]'

const NAMESPACE = 'research.reports'

export default function ReportsPage() {
  const t = useTranslations(NAMESPACE)
  const [reports, setReports] = useState<ReportSummaryV[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  /** 字符串是后端消息（空串 = 首屏加载失败且没有消息）；对象是前端自己的失败，渲染时再翻译（PITFALLS §43）。 */
  const [errorText, setErrorText] = useState<string | { key: 'loadMoreFailed' } | null>(null)
  const [query, setQuery] = useState('')
  /** 真正发出去请求的搜索词（防抖后的）。 */
  const [search, setSearch] = useState('')
  /**
   * 后端认了 `q` 吗？
   *
   * 后端还没上线 `q` 时它会被静默忽略（FastAPI 忽略未知 query 参数），
   * 返回的是**全量**列表、`total` 是全量数——这时界面不能把它当搜索结果。
   * 判据：带搜索词请求回来的每一条都含那个词，才算后端真的过滤了。
   * 为假时退回**本地过滤**（只对已加载的那些），并如实说明。
   */
  const [serverSearch, setServerSearch] = useState(true)
  const [reloadKey, setReloadKey] = useState(0)
  /** 请求序号：首屏、刷新、加载更多都写 `reports`，只认最新一次发出的请求。 */
  const seqRef = useRef(0)
  /**
   * 当前这批 `reports` 是用哪个搜索词拉的。
   *
   * **为什么不能直接用 `search` 状态**：搜索词有 300ms 防抖，而
   * `reports` 在防抖结束**之后**才被替换。这中间有个窗口——
   * 用户在这个窗口里点「加载更多」，`loadMore` 会拿**旧的**搜索词去
   * 请求，却用**新的** `reports.length` 当 offset（那是新词的结果数）。
   * 两个数对不上，翻出来的页是错的（重复或缺失的条目）。
   *
   * 所以记下这批数据实际用的词，翻页时用它——请求与 offset 永远同源。
   */
  const loadedSearchRef = useRef('')

  // 别处（侧边栏）删了会话，这里也重拉。
  useEffect(() => subscribeReportsChanged(() => setReloadKey((k) => k + 1)), [])

  // 搜索词防抖：输入停下来 300ms 才真的拿它去请求。
  // 定时器在 effect 的 cleanup 里清掉——用户改完就切页的话不该留下一个待触发的请求。
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query.trim()), SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [query])

  useEffect(() => {
    const controller = new AbortController()
    let cancelled = false
    seqRef.current += 1
    const seq = seqRef.current
    const load = async () => {
      try {
        // 搜索词为空时不带 `q`——后端对空词与不传是同义的。
        const page = await fetchReports(
          { limit: PAGE_SIZE, offset: 0, q: search || undefined },
          controller.signal,
        )
        if (cancelled || seq !== seqRef.current) return
        // 这批数据是用哪个词拉的——翻页时要用同一个词（见 loadedSearchRef）。
        loadedSearchRef.current = search
        setReports(page.items)
        setTotal(page.total)
        setServerSearch(search === '' || page.items.every((r) => matches(r, search)))
        setErrorText(null)
      } catch (err) {
        if (cancelled || seq !== seqRef.current) return
        // 401 由布局层的 AuthGuard 处理（换成登录入口），这里不重复报。
        if (!isUnauthorized(err)) {
          // 空串 = 没有具体原因，渲染时补兜底文案（effect 不依赖 t，切语言不重拉）。
          setErrorText(err instanceof Error ? err.message : '')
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
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- reloadKey / search 是有意的重拉触发器：删了会话、搜索词变了之后要刷新
  }, [reloadKey, search])

  const loadMore = async () => {
    seqRef.current += 1
    const seq = seqRef.current
    setLoadingMore(true)
    try {
      // 搜索词与 offset 共存：后端先按 q 过滤，再分页。
      // **用 loadedSearchRef 而不是 search**：这批 reports 是用那个词拉的，
      // offset 必须是同一个词的结果集里的位置（见 loadedSearchRef 的说明）。
      const q = loadedSearchRef.current
      const page = await fetchReports({ limit: PAGE_SIZE, offset: reports.length, q: q || undefined })
      if (seq !== seqRef.current) return
      // 加载期间有删除时偏移会错开，按 id 去重，避免同一份出现两次。
      setReports((prev) => {
        const seen = new Set(prev.map((r) => r.id))
        return [...prev, ...page.items.filter((r) => !seen.has(r.id))]
      })
      setTotal(page.total)
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : { key: 'loadMoreFailed' })
    } finally {
      setLoadingMore(false)
    }
  }

  // 后端没过滤时，退回本地过滤（只对已加载的那些）。
  const visible = serverSearch ? reports : reports.filter((r) => matches(r, search))
  const threads = groupThreads(visible)
  const hasMore = reports.length < total

  return (
    <div className="flex min-h-full flex-col">
      <Toolbar title={t('title')} search searchPlaceholder={t('searchPlaceholder')} onSearch={setQuery} />

      <div className="px-10 pt-2.5 pb-12">
        <div className="mx-auto w-full max-w-[880px]">
          <Summary
            loading={loading}
            total={total}
            loaded={reports.length}
            searching={search !== ''}
            serverSearch={serverSearch}
          />

          {errorText !== null ? (
            <p role="alert" className="mt-3 mb-0 text-[12.5px] text-caution">
              {typeof errorText === 'string' ? errorText || t('loadFailed') : t(errorText.key)}
            </p>
          ) : null}

          <Body
            loading={loading}
            empty={!loading && visible.length === 0 && errorText === null}
            threads={threads}
            keyword={search}
            onDelete={deleteAndNotify}
            onRename={renameAndNotify}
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
                {loadingMore ? t('loadingMore') : t('loadMore', { count: total - reports.length })}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

/**
 * 报告是否命中搜索词。
 *
 * 与后端的匹配口径一致：标题与原问题，大小写不敏感的包含匹配。
 */
function matches(report: ReportSummaryV, term: string): boolean {
  const needle = term.toLowerCase()
  return (
    report.title?.toLowerCase().includes(needle) === true ||
    report.question.toLowerCase().includes(needle)
  )
}

/** 删除会话并通知侧边栏；本页也订阅了这个通知，会一起重拉。返回 true = 全部删掉。 */
async function deleteAndNotify(ids: number[]): Promise<boolean> {
  const failed = await deleteReports(ids)
  notifyReportsChanged()
  return failed === 0
}

/** 改标题并通知各处重拉。失败返回 false（菜单会提示）。 */
async function renameAndNotify(reportId: number, title: string): Promise<boolean> {
  try {
    await renameReport(reportId, title)
  } catch {
    return false
  }
  notifyReportsChanged()
  return true
}

/**
 * 顶部一行：总数。
 *
 * 搜索时 `total` 是**匹配后**的总数（后端 `q` 过滤后的 count），不是全量。
 * 后端还没支持 `q` 时退回本地过滤——这时说清楚「只在已加载的 N 条里找」。
 */
function Summary({
  loading,
  total,
  loaded,
  searching,
  serverSearch,
}: {
  loading: boolean
  total: number
  loaded: number
  searching: boolean
  serverSearch: boolean
}) {
  const t = useTranslations(NAMESPACE)
  if (loading) return null
  return (
    <p className="m-0 flex items-center gap-2 px-1 pb-2 text-[12.5px] text-body-secondary">
      {searching && serverSearch ? (
        // **用 total 而不是当前页的命中数**：后端返回的 total 就是匹配后的
        // 总数（137 匹配就显示 137）。用当前页的条数会显示「匹配 50 条」，
        // 与「共 137 次研究」自相矛盾——用户以为只有 50 条，翻页后数字还变。
        <span>{t('matched', { count: total })}</span>
      ) : (
        <span>{t('total', { count: total })}</span>
      )}
      {searching && !serverSearch ? (
        <span className="text-body-tertiary">{t('localSearchOnly', { count: loaded })}</span>
      ) : null}
      {!searching && loaded < total ? <span className="text-body-tertiary">{t('loaded', { count: loaded })}</span> : null}
    </p>
  )
}

function Body({
  loading,
  empty,
  threads,
  keyword,
  onDelete,
  onRename,
}: {
  loading: boolean
  empty: boolean
  threads: ResearchThread[]
  keyword: string
  onDelete: (ids: number[]) => Promise<boolean>
  onRename: (reportId: number, title: string) => Promise<boolean>
}) {
  const t = useTranslations(NAMESPACE)
  const locale = useLocale()
  if (loading) {
    return <ReportsSkeletonBody />
  }
  // 搜索无结果先于「还没有研究记录」——有搜索词时空列表是「搜不到」，
  // 不是「还没研究过」。
  if (keyword && threads.length === 0) {
    return (
      <div className="mt-[90px]">
        <NoHit title={t('noHitTitle', { keyword })} hint={t('noHitHint')} />
      </div>
    )
  }
  if (empty) return <EmptyState />
  const sections = groupByBucket(threads, (thread) => thread.rounds[0]?.report.created_at ?? '', locale)
  return (
    <div className="flex flex-col gap-5">
      {sections.map((section) => (
        <section key={section.bucket} aria-label={section.bucket}>
          <h2 className="m-0 px-1 pb-1.5 text-[12px] font-semibold text-body-tertiary">{section.bucket}</h2>
          <m.ol variants={staggerContainer} initial="hidden" animate="visible" className={LIST_CARD}>
            {section.items.map((thread) => (
              <RecordThread key={thread.key} thread={thread} onDelete={onDelete} onRename={onRename} />
            ))}
          </m.ol>
        </section>
      ))}
    </div>
  )
}

function EmptyState() {
  const t = useTranslations(NAMESPACE)
  return (
    <div className="mt-16 flex flex-col items-center text-center">
      <p className="m-0 text-[17px] font-semibold text-title">{t('emptyTitle')}</p>
      <p className="mt-1.5 mb-0 text-[13px] text-body-secondary">{t('emptyHint')}</p>
      <Link
        href={'/explore' as Route}
        className="mt-5 flex h-9 items-center rounded-pill bg-btn-primary px-4 text-[13.5px] font-medium text-btn-primary-text no-underline shadow-btn-primary"
      >
        {t('emptyAction')}
      </Link>
    </div>
  )
}
