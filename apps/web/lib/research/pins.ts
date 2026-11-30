/**
 * 置顶会话（侧边栏「最近研究」）。
 *
 * 后端还没有置顶字段（`docs/TODO-backend.md` BE-8），先存在浏览器本地：
 * - 键按用户分开（`argus.pinnedThreads.<userId>`）：同一浏览器换账号登录时不串
 * - 存的是会话的 key（原问题文本，见 `lib/research/threads.ts`），新置顶的在前
 * - 换浏览器 / 清缓存会丢，后端字段就绪后迁过去
 */

import { useSyncExternalStore } from 'react'

const KEY_PREFIX = 'argus.pinnedThreads.'
/** 同一页内改了置顶时通知订阅方（`storage` 事件只在别的标签页触发）。 */
const PINS_EVENT = 'argus:pins-changed'
const EMPTY = '[]'

function storageKey(userId: number): string {
  return `${KEY_PREFIX}${userId}`
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('storage', onChange)
  window.addEventListener(PINS_EVENT, onChange)
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener(PINS_EVENT, onChange)
  }
}

/** 本地数据被手改坏了就当没有置顶——这只是界面偏好，不值得打断用户。 */
function parse(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

export interface PinnedThreads {
  /** 置顶的会话 key，新置顶的在前。 */
  pinned: readonly string[]
  togglePin: (key: string) => void
}

/** 读写当前用户的置顶。`userId` 为空（用户信息还没取到）时没有置顶、也不能改。 */
export function usePinnedThreads(userId: number | undefined): PinnedThreads {
  // 快照用原始字符串：useSyncExternalStore 按引用比较，每次 parse 出新数组会死循环。
  const raw = useSyncExternalStore(
    subscribe,
    () => (userId === undefined ? EMPTY : (window.localStorage.getItem(storageKey(userId)) ?? EMPTY)),
    () => EMPTY,
  )
  const pinned = parse(raw)

  const togglePin = (key: string) => {
    if (userId === undefined) return
    const next = pinned.includes(key) ? pinned.filter((k) => k !== key) : [key, ...pinned]
    window.localStorage.setItem(storageKey(userId), JSON.stringify(next))
    window.dispatchEvent(new Event(PINS_EVENT))
  }

  return { pinned, togglePin }
}
