/**
 * 知识图谱的「显示」选项记在浏览器本地，刷新后不重置。
 *
 * - 键按用户分开（`argus.graphPrefs.<userId>`），与 `argus.spaces.<userId>` 同一命名风格，换账号不串
 * - 只记筛选类：三类节点开关、闲置资料开关、连线长度、选中的研究空间
 * - **不记**平移缩放（布局相关，节点会变）、选中节点、搜索词
 * - 读出来的内容不合法就逐项回落到默认值；界面偏好不值得打断用户
 */

import { useSyncExternalStore } from 'react'

import type { NodeKind } from './build'

export interface BoardPrefs {
  shown: Record<NodeKind, boolean>
  showIdle: boolean
  linkDistance: number
  /** 选中的研究空间 id；空串 = 全部空间。空间已删除由使用方按现有空间列表判定。 */
  spaceId: string
}

export const LINK_DISTANCE_MIN = 50
export const LINK_DISTANCE_MAX = 160
const LINK_DISTANCE_DEFAULT = 90

const KEY_PREFIX = 'argus.graphPrefs.'
const EVENT = 'argus:graph-prefs-changed'

function storageKey(userId: number): string {
  return `${KEY_PREFIX}${userId}`
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('storage', onChange)
  window.addEventListener(EVENT, onChange)
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener(EVENT, onChange)
  }
}

/** 读原始字符串；存储被禁用（隐私模式等）时当作没有。 */
function read(userId: number): string {
  try {
    return window.localStorage.getItem(storageKey(userId)) ?? ''
  } catch {
    return ''
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** 逐项校验：某一项坏了只让那一项回落默认，不连累其他项。 */
function parse(raw: string): BoardPrefs {
  let value: unknown = null
  try {
    value = JSON.parse(raw)
  } catch {
    // 空串或坏 JSON：全部用默认值。
  }
  const obj = isRecord(value) ? value : {}
  const shownRaw = isRecord(obj.shown) ? obj.shown : {}
  const distance = obj.linkDistance
  return {
    shown: {
      research: shownRaw.research !== false,
      mine: shownRaw.mine !== false,
      web: shownRaw.web !== false,
    },
    showIdle: obj.showIdle !== false,
    linkDistance:
      typeof distance === 'number' && Number.isFinite(distance)
        ? Math.min(LINK_DISTANCE_MAX, Math.max(LINK_DISTANCE_MIN, Math.round(distance)))
        : LINK_DISTANCE_DEFAULT,
    spaceId: typeof obj.spaceId === 'string' ? obj.spaceId : '',
  }
}

export interface BoardPrefsStore {
  prefs: BoardPrefs
  /** 基于**写入时刻**存的最新值改，不用渲染时的快照，连续操作不会互相覆盖。用户信息未取到时不写。 */
  update: (change: (prev: BoardPrefs) => BoardPrefs) => void
}

export function useBoardPrefs(userId: number | undefined): BoardPrefsStore {
  // 快照用原始字符串：useSyncExternalStore 按引用比较，每次 parse 出新对象会死循环。
  const raw = useSyncExternalStore(
    subscribe,
    () => (userId === undefined ? '' : read(userId)),
    () => '',
  )

  const update: BoardPrefsStore['update'] = (change) => {
    if (userId === undefined) return
    window.localStorage.setItem(storageKey(userId), JSON.stringify(change(parse(read(userId)))))
    window.dispatchEvent(new Event(EVENT))
  }

  return { prefs: parse(raw), update }
}
