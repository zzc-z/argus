'use client'

/**
 * 研究空间两个页面共用的数据：我的全部研究与资料。
 *
 * 空间里只存 id，被删掉的研究 / 资料 id 还留着——计数和列表都要按这里取到的数据过滤，
 * 不能直接数空间里的 id。
 */

import { useEffect, useState } from 'react'

import { ApiError } from '@/lib/api/client'
import { fetchAllReports, type ReportSummaryV } from '@/lib/api/reports'
import { fetchSources, type SourceV } from '@/lib/api/sources'
import { subscribeReportsChanged } from '@/lib/research/events'

export interface SpaceData {
  reports: ReportSummaryV[]
  sources: SourceV[]
}

/** 拉全部研究与资料。别处删了研究后重拉。 */
export function useSpaceData(): { data: SpaceData | null; errorText: string | null } {
  const [data, setData] = useState<SpaceData | null>(null)
  const [errorText, setErrorText] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => subscribeReportsChanged(() => setReloadKey((k) => k + 1)), [])

  useEffect(() => {
    const controller = new AbortController()
    let cancelled = false
    const load = async () => {
      try {
        const [{ reports }, sources] = await Promise.all([
          fetchAllReports(controller.signal),
          fetchSources(controller.signal),
        ])
        if (cancelled) return
        setData({ reports, sources: sources.items })
        setErrorText(null)
      } catch (err) {
        if (cancelled) return
        // 401 由布局层的 AuthGuard 处理（换成登录入口），这里不重复报。
        if (!(err instanceof ApiError && err.status === 401)) {
          setErrorText(err instanceof Error ? err.message : '加载空间内容失败')
        }
      }
    }
    void load()
    return () => {
      cancelled = true
      controller.abort()
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- reloadKey 是有意的重拉触发器：删了研究之后要刷新
  }, [reloadKey])

  return { data, errorText }
}

/** 空间里还存在的研究与资料。 */
export function itemsOfSpace(
  data: SpaceData,
  space: { reportIds: readonly number[]; sourceIds: readonly number[] },
): SpaceData {
  const reportIds = new Set(space.reportIds)
  const sourceIds = new Set(space.sourceIds)
  return {
    reports: data.reports.filter((r) => reportIds.has(r.id)),
    sources: data.sources.filter((s) => sourceIds.has(s.id)),
  }
}
