/**
 * 后端 API 客户端。
 *
 * 前端跑在 3000，后端在 8000，跨域，所以每个请求都必须带
 * `credentials: 'include'`——不然浏览器的 cookie jar 不会带上 argus_session，
 * 后端一律回 401。这是跨域 + cookie 认证最容易踩的坑。
 */

import { getApiTranslator } from '@/lib/i18n/translator'

export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE ?? 'http://localhost:8000'

/** 后端错误响应体（FastAPI HTTPException 的形状）。 */
interface ApiErrorBody {
  /**
   * 错误详情。
   *
   * **422 时是数组**（字段级校验），形状是 `{ loc, msg, type }[]`——
   * 直接赋给字符串会得到 `[object Object]`。
   */
  detail?: string | { msg?: string }[]
}

/**
 * 把 FastAPI 的 ``detail`` 变成一句人话。
 *
 * 422（字段级校验）时 detail 是**数组**，每项一个字段的错误。
 * 把数组直接当字符串用，界面上会显示 `[object Object]`——用户完全
 * 不知道发生了什么（症状：搜索框里粘贴一段长文本就报这个）。
 *
 * 拼成人话：把各项的 msg 拼起来，用「；」隔开。
 */
export function detailText(detail: ApiErrorBody['detail']): string | null {
  if (!detail) return null
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    // oxlint-disable-next-line react-doctor/js-flatmap-filter -- 错误文案的拼接，读起来比 reduce 直观；只在出错时走一次
    const parts = detail.map((x) => x.msg ?? '').filter(Boolean)
    return parts.length > 0 ? parts.join('；') : null
  }
  return null
}

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

/** 连不上时抛的错误名：请求没发出去或没收到响应（断网、服务没起、跨域被拒）。 */
const NETWORK_ERROR = 'NetworkError'

/** `fetch` 连不上时抛 `TypeError`（各浏览器文字不同），换成中文说明，原始错误放进 `cause`；取消等原样抛出。 */
export function asNetworkError(err: unknown): never {
  if (!(err instanceof TypeError)) throw err
  throw Object.assign(new Error(getApiTranslator()('client.network'), { cause: err }), { name: NETWORK_ERROR })
}

/** 是不是「连不上后端」。 */
export function isNetworkError(err: unknown): boolean {
  return err instanceof Error && err.name === NETWORK_ERROR
}

/**
 * 是不是 401（没登录）。401 由布局层的 AuthGuard 处理（换成登录入口），调用方一般不再当失败报；
 * 只有 401 能证明用户没登录，网络失败、后端 500 都不能。
 */
export function isUnauthorized(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401
}

/**
 * 请求失败时给用户看的原因。只有接口错误和连不上有现成的中文说明；其余是本地处理数据时
 * 出的错，原样说出来——归到网络上会让真正的原因看不见。
 */
export function reasonOf(err: unknown): string {
  if (err instanceof ApiError) return err.message
  const t = getApiTranslator()
  if (!(err instanceof Error)) return t('client.localError', { message: String(err) })
  return isNetworkError(err) ? err.message : t('client.localError', { message: err.message })
}

/**
 * 发一个带 cookie 的 JSON 请求。
 *
 * 401 单独抛出 ApiError（status 401），让调用方决定跳登录页还是弹提示——
 * 不在这里自动跳，因为 /me 这类接口在登录页刷新时被调用是正常的，
 * 自动跳会造成「刷新即跳转」的循环。
 */
export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  // 只在有请求体时声明 JSON：跨域（3000→8000）下 GET 带 `Content-Type: application/json`
  // 会变成非简单请求，每个新 URL 多一次 OPTIONS 预检。FormData 不能设——
  // 浏览器要自己带 multipart boundary。调用方显式给了 Content-Type 就不覆盖。
  const headers = new Headers(init.headers)
  if (init.body != null && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: 'include',
    // no-store：所有 API 都是带 cookie 的私有读，而 fetch 默认走 HTTP 启发式
    // 缓存，GET 响应可被缓存。登录/登出后同一个 URL 的语义已经变了（/me 从
    // 200 变 401），复用旧响应会让 AuthGuard 拿着过期结论把已登录用户踢回
    // 登录页。放在 spread 之后是有意的——不允许调用方覆盖。
    cache: 'no-store',
    headers,
  }).catch(asNetworkError)

  if (!res.ok) {
    let message = getApiTranslator()('client.requestFailed', { status: res.status })
    try {
      const body = (await res.json()) as ApiErrorBody
      message = detailText(body.detail) ?? message
    } catch {
      // 响应体不是 JSON（比如网关返回的 HTML 错误页），保留默认文案
    }
    throw new ApiError(res.status, message)
  }

  // 204 No Content 没有响应体，json() 会抛错
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

/**
 * SSE 单帧的形状。后端 `app/services/stream.py::encode_frame` 产出：
 *
 *     data: {"type": "delta", "v": {"node_id": "writer", "text": "…"}}\n\n
 *
 * 事件类别放在 JSON 里的 `type` 字段而不是 SSE 原生的 `event:` 行——
 * 这样消费端只有一条解析路径：`split('\n\n')` → 去掉前缀 → JSON.parse
 * → switch (type)。`v` 是该类别自己的字段集。
 */
export type SseEvent = { type: string; v: Record<string, unknown> }

/**
 * 消费 SSE 流，逐帧回调。
 *
 * **不能用 EventSource**：它只支持 GET，且 withCredentials 默认 false。
 * 我们的端点是 POST + JSON body，而且必须带 argus_session cookie，
 * 两条都不满足。fetch + ReadableStream 是唯一可行组合。
 *
 * 错误分两层：HTTP 层（开流之前的 401 / 503 / 422，抛 ApiError，能读到
 * 后端的 detail）与流内层（开流之后的服务端错误，只能从 error 事件的
 * v.message 拿）。这是 SSE 的固有约束——响应头一旦发出就改不了状态码。
 */
export async function apiStream(
  path: string,
  body: unknown,
  onEvent: (event: SseEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(body),
    signal,
  }).catch(asNetworkError)

  await consumeSse(res, onEvent)
}

/**
 * 消费 SSE 流（GET 版本）。
 *
 * 用于「接回一个已经在跑的研究」——服务端把会话持有住了，客户端刷新
 * 或切页之后拿 run id 重新连上就行，不必重新提问（那会再烧一次钱）。
 *
 * 与 `apiStream` 的区别只有两处：方法不同、没有请求体。其余
 * （鉴权 cookie、帧解析、错误处理）完全一样，所以共用 `consumeSse`。
 */
export async function apiStreamGet(
  path: string,
  onEvent: (event: SseEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'GET',
    credentials: 'include',
    headers: {
      Accept: 'text/event-stream',
    },
    signal,
  }).catch(asNetworkError)

  await consumeSse(res, onEvent)
}

/**
 * 读一个 SSE 响应体并逐帧回调。
 *
 * 抽出来是因为 POST 与 GET 两条路径的**解析**完全相同，只有取响应的方式
 * 不同——复制一遍解析逻辑，两边迟早会漂移。
 */
async function consumeSse(
  res: Response,
  onEvent: (event: SseEvent) => void,
): Promise<void> {
  if (!res.ok) {
    let message = getApiTranslator()('client.requestFailed', { status: res.status })
    try {
      const parsed = (await res.json()) as ApiErrorBody
      message = detailText(parsed.detail) ?? message
    } catch {
      // 网关返回的 HTML 错误页，保留默认文案
    }
    throw new ApiError(res.status, message)
  }

  if (!res.body) {
    throw new ApiError(500, getApiTranslator()('client.noStream'))
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  // SSE 以空行分帧，但一个 TCP 块可能只含半帧——必须自己按 \n\n 攒。
  let buffer = ''

  try {
    for (;;) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- 流只能一块接一块按顺序读
      const { done, value } = await reader.read().catch(asNetworkError)
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      let boundary = buffer.indexOf('\n\n')
      while (boundary !== -1) {
        const raw = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        emitFrame(raw, onEvent)
        boundary = buffer.indexOf('\n\n')
      }
    }
    // 服务端可能在最后一帧后没再发 \n\n，把尾巴也处理掉
    if (buffer.trim()) emitFrame(buffer, onEvent)
  } finally {
    reader.releaseLock()
  }
}

/** 解析单帧。格式不对就跳过——一帧坏数据不该中断整个流。 */
function emitFrame(raw: string, onEvent: (event: SseEvent) => void): void {
  for (const line of raw.split('\n')) {
    if (!line.startsWith('data: ')) continue
    try {
      onEvent(JSON.parse(line.slice(6)) as SseEvent)
    } catch {
      // 非 JSON 的 data 行——忽略即可
    }
  }
}
