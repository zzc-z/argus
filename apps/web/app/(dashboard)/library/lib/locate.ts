/**
 * `/library?source=<id>` 定位用的纯函数。
 *
 * 后端 `GET /sources` 每个版本一行（含归档旧版），列表按组展示。报告里引用的
 * 可能是归档旧版的 id，所以要在**所有组的所有版本**里找，而不只看代表版本。
 */

import type { SourceV } from '@/lib/api/sources'
import type { SourceGroup } from './libraryTypes'

/** 每页行数。设计稿只画了 6 行示例，没给页大小 [未核实]；取 20。 */
export const PAGE_SIZE = 20

/** 定位命中的结果。 */
export interface LocatedSource {
  group: SourceGroup
  /** 命中的那一版（不一定是组的代表版本）。 */
  version: SourceV
  /** 命中的是归档旧版（非生效版）。 */
  isArchivedVersion: boolean
}

/** 当前被定位的资料：页面 state 里存的就是它。 */
export interface LibraryFocus {
  groupKey: string
  versionId: number
  /** 读屏播报用的资料名（代表版本的标题）。 */
  title: string
}

/** 在所有组的所有版本里找 `sourceId`；找不到返回 null。 */
export function findGroupOf(
  groups: readonly SourceGroup[],
  sourceId: number,
): LocatedSource | null {
  for (const group of groups) {
    const version = group.versions.find((v) => v.id === sourceId)
    if (version) return { group, version, isArchivedVersion: !version.is_active }
  }
  return null
}

/** 第 `index`（0 起）项所在的页码（1 起）。 */
export function pageOf(index: number, pageSize: number): number {
  return Math.floor(index / pageSize) + 1
}

/** URL 里的 `source` 参数转成 id。只认纯数字，其余视为无效（返回 null）。 */
export function parseSourceParam(raw: string): number | null {
  return /^\d+$/.test(raw) ? Number(raw) : null
}
