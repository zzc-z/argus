import type { Page, Request, Route } from '@playwright/test'

/**
 * API 路径的匹配模式。
 *
 * 匹配**任何源**上的 `/api/v1/` 前缀。不用 `API_BASE` 拼绝对地址，原因见
 * 下面的「为什么用 glob 而不是拼 API_BASE」。
 *
 * ⚠️ 这个字面量不能原样写进块注释——它的中间含 `*` + `/`，会把注释提前
 * 结束。所以它住在代码里，注释只引用它的名字。
 */
const API_GLOB = '**/api/v1/**'

/**
 * 网络层 mock：把浏览器发往后端的请求全部拦下来，返回固定数据。
 *
 * ## 为什么不 mock 服务端
 *
 * argus 的后端是独立的 Python 服务，前端唯一的依赖面就是 HTTP + SSE 契约。
 * 数据请求全在浏览器里发出（explore、reports 页都是 `'use client'`），
 * 所以在浏览器这一层拦截就能拦到全部请求——不需要起一个真的后端。
 *
 * ## 为什么用 glob 而不是拼 API_BASE
 *
 * 前端用的地址来自 `NEXT_PUBLIC_API_BASE`（`lib/api/client.ts`），本地
 * `apps/web/.env.local` 把它设成了 `http://127.0.0.1:8000`。而 Playwright
 * 的测试进程**不加载 `.env.local`**——在 Node 里 import `API_BASE` 拿到的是
 * 缺省值 `http://localhost:8000`，与浏览器实际请求的地址对不上，
 * `page.route` 就会一条都拦不到。
 *
 * 所以用 `API_GLOB`：匹配任何源上的 API 路径。apiBase 是什么都不影响
 * 拦截——**请求路径**才是契约的一部分，源不是。
 *
 * ## CORS 预检
 *
 * 前端在 3100，后端在 8000，跨域。带 `Content-Type: application/json`
 * 的 POST 会先发一个 OPTIONS 预检。
 *
 * 预检走**同一个路径**，所以也在拦截范围内——handler 里单独处理 OPTIONS，
 * 回的响应头与真实后端一致（`Access-Control-Allow-Origin` 回显 Origin、
 * `Access-Control-Allow-Credentials: true`），否则浏览器不放行正式请求。
 */

/** 未登记的请求怎么处理。 */
export type UnhandledPolicy = 'fail' | 'abort'

/** handler：拿到 route，自己 fulfill。 */
export type MockHandler = (route: Route) => Promise<void> | void

/** handler 表。key 是「方法 + 空格 + 路径」（`mockKey` 生成）。 */
export type MockHandlers = Record<string, MockHandler>

export interface MockOptions {
  /**
   * 未登记的请求怎么处理。默认 `'fail'`——大声报错：页面新加了一个请求而
   * mock 没覆盖时，宁可红，也不要白屏还显示绿。
   */
  onUnhandled?: UnhandledPolicy
}

export interface MockApi {
  /** 被实际调用过的「方法 + 路径」。 */
  called: string[]
  /** 未登记而被拦下的请求。 */
  unexpected: string[]
}

/** 把 `POST /api/v1/research/ask` 这样的键规范化。 */
export function mockKey(method: string, pathname: string): string {
  return `${method.toUpperCase()} ${pathname}`
}

/**
 * 路径里带参数的键。
 *
 * `mockKey('GET', '/api/v1/reports/:id')` 匹配 `/api/v1/reports/77`。
 * 没有它就得把每个 id 都登记一遍——而 id 在用例之间是变的。
 */
export function mockPathKey(method: string, pattern: string): string {
  return mockKey(method, pattern)
}

/**
 * 找一个匹配的 handler。
 *
 * 先找**精确匹配**，没有再找**路径参数匹配**（`:id` 匹配一段）。
 * 精确优先：同一个路径既有精确登记又有参数登记时，精确的赢。
 */
function findHandler(
  handlers: MockHandlers,
  method: string,
  pathname: string,
): MockHandler | undefined {
  const exact = handlers[mockKey(method, pathname)]
  if (exact) return exact

  const prefix = `${method.toUpperCase()} `
  const found = Object.entries(handlers).find(([key]) => {
    if (!key.startsWith(prefix)) return false
    const pattern = key.slice(prefix.length)
    return pattern.includes('/:') && matchPathPattern(pattern, pathname)
  })
  return found?.[1]
}

/** `:param` 匹配一段（不含 `/`）。 */
function matchPathPattern(pattern: string, pathname: string): boolean {
  const patternParts = pattern.split('/')
  const pathParts = pathname.split('/')
  if (patternParts.length !== pathParts.length) return false
  return patternParts.every((part, i) => part.startsWith(':') || part === pathParts[i])
}

/**
 * CORS 响应头。
 *
 * `Access-Control-Allow-Origin` **回显 Origin** 而不是写死 `*`——带 cookie 的
 * 跨域请求不允许 `*`（规范如此），浏览器会直接拒绝。
 */
function corsHeaders(request: Request): Record<string, string> {
  const { origin } = request.headers()
  const headers: Record<string, string> = {
    'Access-Control-Allow-Credentials': 'true',
    Vary: 'Origin',
  }
  if (origin) headers['Access-Control-Allow-Origin'] = origin
  return headers
}

/**
 * 预检响应头。
 *
 * `Access-Control-Max-Age` 设成 600 是为了让浏览器**缓存**预检结果——
 * 否则每条 POST 之前都发一次 OPTIONS，用例会慢一大截，而且 trace 里全是噪声。
 */
function preflightHeaders(request: Request): Record<string, string> {
  const { origin, 'access-control-request-headers': requested } = request.headers()
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': requested ?? '*',
    'Access-Control-Max-Age': '600',
    'Access-Control-Allow-Credentials': 'true',
    Vary: 'Origin',
  }
  if (origin) headers['Access-Control-Allow-Origin'] = origin
  return headers
}

/** JSON 响应。 */
export function json(body: unknown, status = 200): MockHandler {
  return async (route) => {
    await route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body),
      headers: corsHeaders(route.request()),
    })
  }
}

/** SSE 响应。body 一次性到达——前端按 `\n\n` 分帧，一次到达与分批到达走同一段解析代码。 */
export function sse(body: string): MockHandler {
  return async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body,
      headers: corsHeaders(route.request()),
    })
  }
}

/** 空响应（204）。 */
export function noContent(): MockHandler {
  return async (route) => {
    await route.fulfill({ status: 204, body: '', headers: corsHeaders(route.request()) })
  }
}

/** 错误响应（HTTPException 的形状：`{"detail": "..."}`）。 */
export function error(status: number, detail: string): MockHandler {
  return json({ detail }, status)
}

/** 网络层失败（连接断开）。用来模拟「后端连不上」。 */
export function networkFail(): MockHandler {
  return async (route) => {
    await route.abort('failed')
  }
}

/** 覆盖某个接口的 handler 表片段。 */
export function override(method: string, pathname: string, handler: MockHandler): MockHandlers {
  return { [mockKey(method, pathname)]: handler }
}

/**
 * 注册 mock。
 *
 * `handlers` 里的 key 是「方法 + 空格 + 路径」（`mockKey` 生成）。
 * 未登记的请求按 `onUnhandled` 处理：`fail` 回 599 并记进 `unexpected`，
 * `abort` 直接中断连接（模拟网络挂）。
 *
 * **handler 表在请求到达时才读**——不是注册时拷贝一份。所以调用方拿到这个
 * 对象后**就地改**它就能换掉某个接口的响应，不必重新注册路由
 * （`page.route` 是叠加不是替换，重复注册会让旧 handler 仍然生效）。
 */
export async function mockApi(
  page: Page,
  handlers: MockHandlers,
  options: MockOptions = {},
): Promise<MockApi> {
  const onUnhandled = options.onUnhandled ?? 'fail'
  const called: string[] = []
  const unexpected: string[] = []

  await page.route(API_GLOB, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())

    // 预检：直接回 CORS 头，不进 handler 表。
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, body: '', headers: preflightHeaders(request) })
      return
    }

    const key = mockKey(request.method(), pathname)
    const handler = findHandler(handlers, request.method(), pathname)
    if (!handler) {
      unexpected.push(key)
      if (onUnhandled === 'abort') {
        await route.abort('failed')
        return
      }
      await route.fulfill({
        status: 599,
        contentType: 'text/plain',
        body: `e2e: 未 mock 的请求 ${key}`,
        headers: corsHeaders(request),
      })
      return
    }

    called.push(key)
    await handler(route)
  })

  return { called, unexpected }
}

/**
 * 一个可由测试放行的挂起点。
 *
 * `route.fulfill` 的 body 一次性到达，测试控制不了「先推一帧、等一下、再推一帧」。
 * 但**要让「响应晚点到」**是能做到的——挂起 handler，等测试调 `release()`
 * 再 fulfill。本期用它断言「运行中」的 UI（停止按钮可见、输入框禁用）。
 */
export interface Gate {
  /** 放行。挂起的请求随之把 body 发出去。 */
  release: () => Promise<void>
  /** 请求是否已经到达（测试 await 它之后就能断言运行态）。 */
  arrived: Promise<unknown>
}

/**
 * 造一个挂起点。
 *
 * `arrived` 在 handler 收到请求时就 resolve（请求已经到了）。
 * `release` resolve 之后 handler 继续 fulfill；`release` 返回的 Promise
 * **等到 fulfill 完成才 resolve**——这样测试 `await release()` 之后
 * 响应确实已经发出去了，不用靠断言重试去等。
 */
export function gate(body: string): Gate & { handler: MockHandler } {
  const arrived = Promise.withResolvers<number>()
  const released = Promise.withResolvers<number>()
  const fulfilled = Promise.withResolvers<number>()

  const handler: MockHandler = async (route) => {
    arrived.resolve(1)
    await released.promise
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body,
      headers: corsHeaders(route.request()),
    })
    fulfilled.resolve(1)
  }

  return {
    handler,
    arrived: arrived.promise,
    release: async () => {
      released.resolve(1)
      await fulfilled.promise
    },
  }
}
