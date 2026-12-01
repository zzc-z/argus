import { useState } from 'react'

import { sortGroups, type SortKey, type SourceGroup } from './libraryTypes'
import { PAGE_SIZE, findGroupOf, pageOf, parseSourceParam, type LibraryFocus } from './locate'

interface LocateArgs {
  /** URL 的 `source` 参数；没有 = null。 */
  sourceParam: string | null
  /** URL 带了 `preview=1`：定位成功后顺手打开命中那一版的预览。 */
  autoPreview: boolean
  /** URL 的 `chunk` 参数（被引切片 id）；预览里高亮它。没有 / 非法 = null。 */
  previewChunkId: number | null
  openPreview: (sourceId: number, chunkId: number | null) => void
  /** 资料列表已加载好、可以定位了（加载中或加载失败时不能判「找不到」）。 */
  ready: boolean
  /** 全部分组（未筛选）。 */
  groups: readonly SourceGroup[]
  /** 当前筛选 + 排序后的分组。 */
  visibleGroups: readonly SourceGroup[]
  sortKey: SortKey
  /** 把状态 / 类型筛选与搜索都清回默认。 */
  resetFilters: () => void
  setPage: (page: number) => void
}

/**
 * `/library?source=<id>` 的定位：算出目标、翻到所在页、必要时清筛选。
 *
 * ## 为什么在渲染期写 state，而不是 effect
 *
 * 目标完全由「参数 + 已加载的列表」推出，不依赖 DOM；放进 effect 会多渲染一轮
 * 且触发 set-state-in-effect。用 React 文档的「渲染期按条件更新自己的 state」写法，
 * 以 `handledParam` 作门闩：同一个参数值只处理一次，所以列表轮询换数据、用户
 * 手动翻页都不会重新定位；参数变成别的值（浏览器前进 / 后退）才会再处理。
 */
export function useLocateSource({
  sourceParam,
  autoPreview,
  previewChunkId,
  openPreview,
  ready,
  groups,
  visibleGroups,
  sortKey,
  resetFilters,
  setPage,
}: LocateArgs) {
  const [focus, setFocus] = useState<LibraryFocus | null>(null)
  const [handledKey, setHandledKey] = useState<string | null>(null)
  const [sourceMissing, setSourceMissing] = useState(false)
  // 门闩的键把 preview 也算进去：只改 `preview` 参数也算一次新的请求。
  const paramKey =
    sourceParam === null ? null : `${sourceParam}|${autoPreview ? 'preview' : ''}|${previewChunkId ?? ''}`

  if (paramKey === null) {
    // 参数没了：下次再带同一个值进来要能重新定位。
    if (handledKey !== null) {
      setHandledKey(null)
      setFocus(null)
      setSourceMissing(false)
    }
  } else if (ready && handledKey !== paramKey && sourceParam !== null) {
    setHandledKey(paramKey)
    const id = parseSourceParam(sourceParam)
    const located = id === null ? null : findGroupOf(groups, id)
    if (located === null) {
      setFocus(null)
      setSourceMissing(true)
    } else {
      const keyOf = (list: readonly SourceGroup[]) =>
        list.findIndex((g) => g.key === located.group.key)
      let index = keyOf(visibleGroups)
      if (index < 0) {
        // 被筛选 / 搜索挡住了：清掉它们，页码按「全部资料」的顺序算。
        resetFilters()
        index = keyOf(sortGroups(groups, sortKey))
      }
      setPage(pageOf(index, PAGE_SIZE))
      setSourceMissing(false)
      // 预览打开的是命中的那一版（可能是归档旧版），与报告引用的一致。
      if (autoPreview) openPreview(located.version.id, previewChunkId)
      setFocus({
        groupKey: located.group.key,
        versionId: located.version.id,
        title: located.group.primary.title,
      })
    }
  }

  return { focus, sourceMissing, clearFocus: () => setFocus(null) }
}
