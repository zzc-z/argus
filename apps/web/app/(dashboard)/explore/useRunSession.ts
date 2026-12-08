'use client'

import * as React from 'react'
import { usePathname, useSearchParams } from 'next/navigation'

import { ApiError, apiStream, apiStreamGet, type SseEvent } from '@/lib/api/client'
import { parseEvent } from '@/lib/api/sse'
import type { RunEventV } from '@/lib/api/sse'

/**
 * 一次研究 run 的客户端会话。
 *
 * ## run id 在 URL 上（主流项目的做法）
 *
 * ChatGPT / Claude / Perplexity 都把会话 id 放进 URL。这不只是「刷新能
 * 恢复」——它还带来三件别处得不到的东西：
 *
 * 1. **可分享**：把链接发给别人，对方打开看到同一轮研究
 * 2. **可收藏**：浏览器的收藏夹能存住某一轮研究
 * 3. **多标签页隔离**：每个标签页有自己的 URL，各跑各的，互不干扰
 *
 * 第三条是 localStorage 方案做不到的 —— 它是全局一份，两个标签页会互相
 * 覆盖（一个标签页的提问被另一个抢走）。
 *
 * ## 地址栏没有 run id = 空白的新研究
 *
 * 以前无 id 时会问后端「最近一轮」并接回去。结果侧边栏的「新研究」
 * （链到 `/explore`）在有研究进行中时永远进不了空白页——刚清掉的 id 又被
 * 补回来。正在跑的那一轮在侧边栏「最近研究」里带绿点，点它就能接回，
 * 不需要这条回退。
 */

export interface RunSession {
  /**
   * 当前这一轮的 run id。
   *
   * 来自 URL。它是**权威**——刷新、分享、收藏都靠它。
   */
  runId: string | null
  /**
   * 连上这个 run。runId 为 null 时什么也不做。
   *
   * 内部会先 abort 上一次连接再重连（幂等）——StrictMode 下 effect 跑
   * 两遍时不会让同一批帧被处理两次。
   */
  connect: (runId: string | null) => void
  /**
   * 发起一轮新研究。
   *
   * 内部会：取消同一标签页上一轮（按 id 精确，不碰别的标签页）、
   * 把新 run id 写进 URL、发请求。
   *
   * `parentReportId` = 这一轮追问的是哪份报告（BE-3）。后端据此把多轮
   * 追问归到一组——不传就是首轮。
   */
  start: (question: string, onEvent: (event: SseEvent) => void, parentReportId?: number) => Promise<void>
  /** 断开连接（不终止生成——生成在服务端跑着）。 */
  disconnect: () => void
  /**
   * 「新建会话」：回到空白状态，**不取消**当前这一轮。
   *
   * 只断开订阅、去掉 URL 上的 run 参数。生成在服务端接着跑，用户从侧边栏
   * 「最近研究」点回来就能接上（服务端回放已生成的部分，再继续推流）。
   * 要停掉它用「停止研究」。
   */
  newSession: () => void
}

export interface UseRunSessionOptions {
  /** 每收到一帧事件就调它。 */
  onEvent: (event: SseEvent) => void
  /** 本轮出错时调它（HTTP 层 / 网络层，流内的 error 帧不走这里）。 */
  onError: (err: unknown) => void
  /** 离开了一轮、回到空白页（新建会话，或地址栏的 run id 被去掉）。调用方清界面。 */
  onBlank: () => void
}

export function useRunSession({ onEvent, onError, onBlank }: UseRunSessionOptions): RunSession {
  const pathname = usePathname()
  const searchParams = useSearchParams()

  // URL 上的 run id。**它就是权威**。
  const runId = searchParams.get('run')

  // 当前的 AbortController。断开时 abort 它。
  const abortRef = React.useRef<AbortController | null>(null)
  // 本标签页正在看的那一轮。重问时按它精确取消。
  const currentRunRef = React.useRef<string | null>(null)

  // 「最新回调」的 ref 模式。
  //
  // 调用方的 `onEvent` / `onError` 通常每次渲染都是新引用（它们捕获了
  // state setter）。如果把它们放进 `useCallback` 的依赖里，connect / start
  // 就会每次渲染都变 —— 而它们要被放进 effect 的依赖里，那条 effect 就
  // 每次渲染都重跑（连接被反复重建）。
  //
  // 所以用 ref 存「最新的那个」，effect 里更新它，连接函数读 ref。
  // **ref 只在 effect 里写** —— 渲染期间写 ref 是 React 明令禁止的
  // （`react-hooks/refs` 规则：渲染期间的 ref 值不可靠）。
  const onEventRef = React.useRef(onEvent)
  const onErrorRef = React.useRef(onError)
  const onBlankRef = React.useRef(onBlank)
  // 「最新 searchParams」的 ref 模式。
  //
  // `useSearchParams()` 返回的**每次渲染都是新对象**（Next 不做 memo）。
  // 把它放进任何 useCallback 的依赖里 → 那个回调每次渲染都变 → 页面上
  // 依赖它的 effect 每次渲染都重跑 → **连接被反复重建**。
  //
  // 症状很具体：服务端把缓冲里的正文一次性回放，用户看到「一下全出」，
  // 而且连接被反复重建 → 页面卡。
  //
  // 所以用 ref 读最新的值，回调的身份保持稳定。
  const searchParamsRef = React.useRef(searchParams)
  React.useEffect(() => {
    onEventRef.current = onEvent
    onErrorRef.current = onError
    onBlankRef.current = onBlank
    searchParamsRef.current = searchParams
  })

  const disconnect = React.useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
  }, [])

  /**
   * 把 run id 写进 URL（查询参数 `run`）。
   *
   * 用 `window.history.replaceState` 而不是 `router.replace`：本项目开了
   * `typedRoutes`，`router.replace` 只接受**字面量**路由（动态拼出来的
   * 字符串编译不过）。而这里改的只是查询参数、路径不变 —— Next 官方文档
   * 给的正是这个用法（docs/01-app/02-guides/single-page-applications.md）。
   *
   * 用 `replaceState` 而非 `pushState`：重问/接回不该让浏览器后退键
   * 回到上一轮 —— 用户按后退期待的是离开这个页面，不是看上一轮的报告。
   *
   * Next 会 patch `history.replaceState`（app-router.js 里），所以改完
   * `useSearchParams` 会跟着更新，effect 会重新触发连接。
   */
  const writeRunIdToUrl = React.useCallback(
    (id: string) => {
      const params = new URLSearchParams(searchParamsRef.current.toString())
      params.set('run', id)
      window.history.replaceState(null, '', `${pathname}?${params.toString()}`)
    },
    [pathname],
  )

  /** 订阅指定的 run。把事件转发给调用方。 */
  const openStream = React.useCallback((target: string) => {
    const controller = new AbortController()
    abortRef.current = controller
    currentRunRef.current = target

    void (async () => {
      try {
        await apiStreamGet(
          `/api/v1/research/runs/${encodeURIComponent(target)}/stream`,
          (event) => onEventRef.current(event),
          controller.signal,
        )
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        // 404 = 那一轮已经被 TTL 清理了（30 分钟没碰）。这不是错误——
        // 回到空态即可，用户看到「尚未提问」比看到一条红色横幅合理。
        if (err instanceof ApiError && err.status === 404) return
        onErrorRef.current(err)
      }
    })()
  }, [])

  const connect = React.useCallback(
    (target?: string | null) => {
      // 先断开上一次。幂等的前提就是这个 —— StrictMode 下 effect 跑两次
      // 时，第二次会 abort 掉第一次然后重新连，结果是「干净地重连一遍」。
      abortRef.current?.abort()
      abortRef.current = null

      const wanted = target ?? runId
      if (wanted) {
        openStream(wanted)
        return
      }
      // 地址栏的 run id 没了（侧边栏「新研究」链到 `/explore`）：界面上还是
      // 刚才那一轮，要清掉。也要忘掉它——否则下一次提问会带着
      // `replace_run_id` 把它在服务端取消。
      if (currentRunRef.current === null) return
      currentRunRef.current = null
      onBlankRef.current()
    },
    [runId, openStream],
  )

  const start = React.useCallback(
    async (question: string, onStartEvent: (event: SseEvent) => void, parentReportId?: number) => {
      abortRef.current?.abort()

      const controller = new AbortController()
      abortRef.current = controller

      // 取消同一标签页上一轮。**按 id 精确**——用户可能开着两个标签页，
      // 按「用户最近一轮」会把另一个标签页的生成掐掉。
      const previous = currentRunRef.current

      try {
        await apiStream(
          '/api/v1/research/ask',
          {
            question,
            replace_run_id: previous ?? undefined,
            // 追问归属：指向父报告。不传就是首轮。
            parent_report_id: parentReportId,
          },
          (event) => {
            // 第一帧带 run id —— 把它写进 URL（见 writeRunIdToUrl 的说明：
            // replaceState，不加历史记录）。
            if (event.type === 'run') {
              const run = parseEvent<RunEventV>(event)
              currentRunRef.current = run.run_id
              writeRunIdToUrl(run.run_id)
            }
            onStartEvent(event)
          },
          controller.signal,
        )
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        onErrorRef.current(err)
      }
    },
    [writeRunIdToUrl],
  )

  const newSession = React.useCallback(() => {
    // 只断开订阅，**不取消**这一轮：它在服务端接着跑，从侧边栏点回来能接上。
    abortRef.current?.abort()
    abortRef.current = null
    // 先忘掉这一轮再改 URL：改 URL 触发的 connect(null) 看到它是 null，
    // 不会再清一遍界面。
    currentRunRef.current = null

    // `replaceState` 不加历史记录：用户按后退键期待的是离开这个页面，
    // 不是回到刚才那一轮。
    const params = new URLSearchParams(searchParamsRef.current.toString())
    params.delete('run')
    const query = params.toString()
    window.history.replaceState(null, '', query ? `${pathname}?${query}` : pathname)

    // URL 本来就没有 run id 时（例如开流前就报错的那一轮）改 URL 不会触发
    // 重连，所以清界面直接在这里做。
    onBlankRef.current()
  }, [pathname])

  // 卸载时断开连接（**不终止生成**——生成在服务端跑着）。
  React.useEffect(
    () => () => {
      abortRef.current?.abort()
    },
    [],
  )

  // 返回的对象**必须 memo**。
  //
  // 调用方会把它放进 effect 的依赖里（`[session.runId, session]`）。
  // 不 memo 的话每次渲染都是新对象 → effect 每次渲染都重跑 → 每次都
  // 重连 → 服务端把缓冲里的正文**一次性回放** → 用户看到「一下全出」，
  // 而且连接被反复重建 → 页面卡。
  return React.useMemo(
    () => ({ runId, connect, start, disconnect, newSession }),
    [runId, connect, start, disconnect, newSession],
  )
}
