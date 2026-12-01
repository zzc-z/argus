'use client'

/**
 * 图谱的取数：研究列表 + 资料列表，再逐份取研究详情（引用在详情里）。
 *
 * - 有真实进度：已读完几次研究的引用
 * - 取到的详情留在缓存里，「重试」只重取失败的那几份
 * - 部分失败时也拼出一张图，由页面决定要不要「先看已取到的」
 * - 别处删了研究后重拉；已经在显示的图保留到新图拼好
 */

import { useEffect, useRef, useState } from 'react'

import { ApiError, reasonOf } from '@/lib/api/client'
import { fetchReport, fetchReports, type ReportDetailV } from '@/lib/api/reports'
import { fetchSources } from '@/lib/api/sources'
import { subscribeReportsChanged } from '@/lib/research/events'

import { buildGraph, neighborsOf, type GraphData } from './build'

/** 图上画最近多少份研究：每份要单独取一次详情。 */
export const GRAPH_REPORT_LIMIT = 40
/** 详情请求同时在途的上限。 */
const DETAIL_CONCURRENCY = 6

export interface Graph {
  data: GraphData
  neighbors: Map<string, Set<string>>
  /** 列表里有几份研究（不管详情取没取到）。 */
  reportCount: number
}

export interface GraphFailure {
  /** 没取到的研究数；0 = 连列表都没取到。 */
  failed: number
  /** 取到的研究数。 */
  loaded: number
  reason: string
}

export interface GraphProgress {
  done: number
  total: number
}

interface LoadState {
  graph: Graph | null
  failure: GraphFailure | null
  progress: GraphProgress | null
}

type Update = (patch: Partial<LoadState>) => void
type Cache = Map<number, ReportDetailV>

const INITIAL: LoadState = { graph: null, failure: null, progress: null }

export function useGraphData() {
  const [state, setState] = useState<LoadState>(INITIAL)
  const [attempt, setAttempt] = useState(0)
  /** 用户对哪一次失败选了「先看已取到的」。之后再失败是另一个对象，会重新提示。 */
  const [accepted, setAccepted] = useState<GraphFailure | null>(null)
  const cacheRef = useRef<Cache>(new Map())

  useEffect(() => subscribeReportsChanged(() => setAttempt((k) => k + 1)), [])

  useEffect(() => {
    const controller = new AbortController()
    void loadGraph(cacheRef.current, controller.signal, (patch) => {
      if (!controller.signal.aborted) setState((prev) => ({ ...prev, ...patch }))
    })
    return () => controller.abort()
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- attempt 是有意的重拉触发器：重试、删了研究之后
  }, [attempt])

  const retry = () => {
    setState(INITIAL)
    setAttempt((k) => k + 1)
  }

  return {
    ...state,
    partialAccepted: state.failure !== null && state.failure === accepted,
    acceptPartial: () => setAccepted(state.failure),
    retry,
  }
}

/** 401 由布局层的 AuthGuard 处理（换成登录入口），这里不当失败报。 */
function isUnauthorized(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401
}

async function loadGraph(cache: Cache, signal: AbortSignal, update: Update): Promise<void> {
  try {
    const [page, sources] = await Promise.all([
      fetchReports({ limit: GRAPH_REPORT_LIMIT }, signal),
      fetchSources(signal),
    ])
    const ids = page.items.map((r) => r.id)
    const missing = ids.filter((id) => !cache.has(id))
    const total = ids.length
    let done = total - missing.length
    update({ progress: { done, total } })
    const errors = await fetchDetails(missing, signal, (detail) => {
      cache.set(detail.id, detail)
      done += 1
      update({ progress: { done, total } })
    })
    // 已作废（卸载 / dev 下 StrictMode 的第一轮 / 新一轮重拉）：别再白拼一张图。
    if (signal.aborted || errors.some(isUnauthorized)) return
    const details = ids.flatMap((id) => cache.get(id) ?? [])
    const data = buildGraph(details, sources.items)
    const failure = errors.length
      ? { failed: errors.length, loaded: details.length, reason: reasonOf(errors[0]) }
      : null
    update({ graph: { data, neighbors: neighborsOf(data), reportCount: total }, failure, progress: null })
  } catch (err) {
    if (isUnauthorized(err)) return
    update({ failure: { failed: 0, loaded: 0, reason: reasonOf(err) }, progress: null })
  }
}

/** 分批取详情：一批并发，批与批之间串行，避免一下打出几十个请求。返回各次失败的原因。 */
async function fetchDetails(
  ids: readonly number[],
  signal: AbortSignal,
  onDetail: (detail: ReportDetailV) => void,
): Promise<unknown[]> {
  if (ids.length === 0 || signal.aborted) return []
  const batch = await Promise.allSettled(
    ids.slice(0, DETAIL_CONCURRENCY).map(async (id) => onDetail(await fetchReport(id, signal))),
  )
  const errors = batch.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : []))
  // oxlint-disable-next-line react-doctor/server-sequential-independent-await -- 分批限流，故意串行
  const rest = await fetchDetails(ids.slice(DETAIL_CONCURRENCY), signal, onDetail)
  return [...errors, ...rest]
}
