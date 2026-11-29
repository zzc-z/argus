/**
 * 「研究记录变了」的全局通知。
 *
 * 侧边栏（`NewShell` 取数）与研究记录页各自拉列表；在一边删了会话，另一边
 * 也要刷新。两者不在同一棵状态树里，用一个 window 事件通知最省事——
 * 不为这一件事引入全局状态库（项目也没装）。
 */

const EVENT = 'argus:reports-changed'

/** 删除 / 改名之后调用，让所有在显示研究列表的地方重拉。 */
export function notifyReportsChanged(): void {
  window.dispatchEvent(new Event(EVENT))
}

/** 订阅。返回取消订阅函数（放进 Effect 的 cleanup）。 */
export function subscribeReportsChanged(listener: () => void): () => void {
  window.addEventListener(EVENT, listener)
  return () => window.removeEventListener(EVENT, listener)
}
