import { useSyncExternalStore } from 'react'

/**
 * localStorage 里一个字符串键的订阅 / 读写，供「界面偏好存浏览器本地」的各处共用。
 *
 * 各处只留自己的 parse / 校验；这里统一三件事：
 * - 订阅：`storage` 事件（只在别的标签页触发，且只响应同一个键）+ 同页自定义事件
 * - 读：存储被禁用（隐私模式等）时当作没有，返回空串
 * - 写：配额满 / 存储被禁用时静默失败、不抛，写成功后派发同页事件
 */

const NOOP = (): void => undefined

/**
 * 读原始字符串；没有这个键、或存储不可用（隐私模式、被策略禁用，访问 `localStorage` 本身就会抛）都返回 ''。
 * 界面偏好读不到只是回落默认值，不值得让组件渲染时抛错。
 */
export function readStoredString(key: string): string {
  if (typeof window === 'undefined') return ''
  try {
    return window.localStorage.getItem(key) ?? ''
  } catch {
    // 存储不可用：当作没有。
    return ''
  }
}

/**
 * 写原始字符串（`null` = 删除这个键）。成功返回 true，并在给了 `event` 时派发同页事件
 * （`storage` 事件不会在写入它的那个页面触发，同页订阅方只能靠自定义事件）。
 *
 * 写失败（配额满、隐私模式）不抛、不派发事件，返回 false：存不上只是下次打开没记住，
 * 不该让点击处理函数抛错。需要「写失败就别往下做」的调用方（如先备份再覆盖）看返回值。
 */
export function writeStoredString(key: string, value: string | null, event?: string): boolean {
  if (typeof window === 'undefined') return false
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch {
    // 配额满 / 存储不可用：静默失败，见上。
    return false
  }
  if (event !== undefined) window.dispatchEvent(new Event(event))
  return true
}

/**
 * 订阅一个键的变化，返回退订函数。
 * `storage` 事件的 `key` 为 null 表示整个存储被清空（`localStorage.clear()`），也要响应。
 */
export function subscribeStored(key: string, event: string, onChange: () => void): () => void {
  if (typeof window === 'undefined') return NOOP
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === key) onChange()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener(event, onChange)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(event, onChange)
  }
}

/**
 * 订阅 localStorage 里一个键的原始字符串。
 *
 * - `key` 为 null（如用户信息还没取到）时不读不写：快照恒为 ''，`write` 什么都不做
 * - 快照是原始字符串：`useSyncExternalStore` 按引用比较，每次 parse 出新对象会死循环，
 *   所以 parse 留在调用方、对 `raw` 做
 * - 服务端快照是 ''
 * - `event` 是同页通知用的自定义事件名，各处自己定
 */
export function useStoredString(
  key: string | null,
  event: string,
): readonly [raw: string, write: (next: string | null) => void] {
  const raw = useSyncExternalStore(
    // 订阅函数随 key 变化；key 不变时重订阅只是摘掉再挂上同样的监听，不会漏事件。
    (onChange) => (key === null ? NOOP : subscribeStored(key, event, onChange)),
    () => (key === null ? '' : readStoredString(key)),
    () => '',
  )
  const write = (next: string | null) => {
    if (key !== null) writeStoredString(key, next, event)
  }
  return [raw, write]
}
