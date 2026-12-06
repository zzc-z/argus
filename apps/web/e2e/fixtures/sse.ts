/**
 * SSE 帧的构造与编码。
 *
 * 与后端 `apps/api/app/services/stream.py::encode_frame` **逐字一致**：
 * `data: {"type": ..., "v": {...}}\n\n`，帧间用空行分隔。
 *
 * 前端 `consumeSse` 按 `\n\n` 分帧，所以这里必须保留帧尾的空行——
 * 少一个 `\n`，最后一帧就粘在前一帧的 JSON 后面，两帧一起 parse 失败被丢掉。
 */

/**
 * 一帧。
 *
 * `v` 的类型由调用点给——通常是 `lib/api/sse.ts` 里的那些契约类型
 * （`RunEventV` / `DeltaEventV` / …）。**这就是 mock 与后端契约的连接点**：
 * 后端改了字段、前端类型跟着改了，这里没改时 `tsc` 会直接报错，
 * mock 不会悄悄跟契约脱节。
 */
export interface SseFrame<T extends object = object> {
  type: string
  v: T
}

/** 造一帧。 */
export function frame<T extends object>(type: string, v: T): SseFrame<T> {
  return { type, v }
}

/** 把事件数组编码成 SSE body。 */
export function encodeSse(events: readonly SseFrame<object>[]): string {
  return events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('')
}
