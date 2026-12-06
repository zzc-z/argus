import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'use-intl'

import { isUnauthorized } from '@/lib/api/client'
import { fetchSources, type SourceV } from '@/lib/api/sources'

/** 列表有资料在处理时的重拉间隔。与弹窗逐条轮询同一节奏。 */
const LIST_POLL_MS = 1500

/** 列表轮询最长持续多久（10 分钟）。正常摄取远短于此，超过多半是卡住了。 */
const LIST_POLL_MAX_MS = 10 * 60 * 1000

/**
 * 拉全量资料。
 *
 * 首屏加载、轮询、操作后的刷新都用它。**不按状态过滤**——库里所有版本都返回，
 * 筛选是前端的事。
 */
async function loadSources(signal?: AbortSignal): Promise<SourceV[]> {
  const data = await fetchSources(signal)
  return data.items
}

/**
 * 资料库的数据层：首屏加载 + 有未完成资料时的轮询 + 手动刷新。
 *
 * `paused` 为 true 时让出轮询（添加资料弹窗开着时它有自己的逐条轮询，
 * 两边同时打请求没有意义）。
 */
export function useLibrarySources(paused: boolean) {
  const t = useTranslations('library.page')
  // 存的是**后端对象**而非展示行：筛选与统计都要原始 status / source_type，
  // 映射后的展示态反推不回去。
  const [sources, setSources] = useState<SourceV[]>([])
  const [loading, setLoading] = useState(true)
  const [errorText, setErrorText] = useState<LibraryError | null>(null)
  /**
   * 列表请求序号。首屏、轮询、操作后的 refresh 三处都会写 `sources`，
   * 每发一次请求 +1，响应回来时序号不是最新就丢掉——否则删资料前发出的
   * 那次轮询晚到，会把刚删掉的行盖回来。
   */
  const listSeqRef = useRef(0)

  useEffect(() => {
    const controller = new AbortController()

    async function load() {
      listSeqRef.current += 1
      const seq = listSeqRef.current
      try {
        const items = await loadSources(controller.signal)
        if (controller.signal.aborted) return
        if (seq === listSeqRef.current) setSources(items)
      } catch (err: unknown) {
        if (controller.signal.aborted) return
        // 401 不在这里报：登录态由布局层的 AuthGuard 负责（未登录时它把
        // 整页换成登录入口）。列表页再弹一条「未登录」横幅，等于把同一件事
        // 说两遍，且它会盖在筛选栏上方、看起来像筛选坏了。
        if (!isUnauthorized(err)) {
          setErrorText(err instanceof Error ? err.message : '')
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    // setSources / setLoading 发生在**异步网络请求的回调里**（await 之后），
    // 不是 effect body 里的同步调用——所以不触发 react-hooks/set-state-in-effect。
    // 与 `lib/auth/UserContext.tsx` 同一处理：本项目不引数据层，effect 是
    // 唯一选择。
    void load()
    return () => controller.abort()
  }, [])

  // 列表里还有没处理完的资料时，自己隔一会儿重拉一次，直到全部进入终态。
  const hasProcessing = sources.some((s) => s.status !== 'indexed' && s.status !== 'failed')
  const shouldPoll = hasProcessing && !paused

  useEffect(() => {
    const controller = new AbortController()
    const startedAt = Date.now()
    let timer: ReturnType<typeof setTimeout> | null = null

    // 自调度：上一次请求回来后才排下一拍，慢请求不会堆叠（web.md W5）。
    const tick = async () => {
      listSeqRef.current += 1
      const seq = listSeqRef.current
      try {
        const items = await loadSources(controller.signal)
        if (controller.signal.aborted) return
        if (seq === listSeqRef.current) setSources(items)
      } catch (err) {
        // 单次失败不打断：下一拍再试。真失败会落在资料自己的 status 上。
        if (controller.signal.aborted) return
        // **401 停轮询**：登录态没了（过期 / 被登出），继续打只会一直收到 401。
        // 登录入口由布局层的 AuthGuard 处理（它把整页换成登录入口），
        // 这里不重复报——与首屏加载那处的处理一致。
        if (isUnauthorized(err)) return
      }
      // 轮询有上限：摄取跑在后端进程里，后端中途重启会让资料永远停在中间态
      // （后端目前没有启动时回收，见 docs/TODO-backend.md），不设上限页面
      // 开着就每 1.5 秒拉一次全量、永不停。到点后停下，刷新页面会重新开始。
      if (Date.now() - startedAt >= LIST_POLL_MAX_MS) return
      timer = setTimeout(() => {
        void tick()
      }, LIST_POLL_MS)
    }
    if (shouldPoll) {
      timer = setTimeout(() => {
        void tick()
      }, LIST_POLL_MS)
    }

    return () => {
      controller.abort()
      if (timer !== null) clearTimeout(timer)
    }
  }, [shouldPoll])

  /**
   * 重新拉全量。
   *
   * 切换生效版、删资料、上传新版本之后都要重来一遍：那些操作会改整组
   * 的状态（组内其他版本转归档、生效版接管），本地改一行要同步维护
   * 「哪些行同组」——那是后端的判断，前端不该猜。
   */
  const refresh = async () => {
    listSeqRef.current += 1
    const seq = listSeqRef.current
    try {
      const items = await loadSources()
      if (seq !== listSeqRef.current) return
      setSources(items)
      setErrorText(null)
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : '')
    }
  }

  // 前端自己的文案在这里按当前语言取：放进 effect 会让 effect 依赖 t、切语言时白白重拉；
  // 存成品文案则切语言后不变（PITFALLS §43）。
  const message = (e: LibraryError | null): string | null => {
    if (e === null) return null
    if (typeof e === 'string') return e === '' ? t('loadFailed') : e
    return e.key === 'deleteFailed' ? t('deleteFailed', { failed: e.failed }) : t(e.key)
  }
  return { sources, loading, errorText: message(errorText), setErrorText, refresh }
}

/**
 * 资料库的错误：字符串是后端消息（原样显示，空串表示没有可用消息）；
 * 对象是前端自己的失败，存 key 与参数，渲染时再翻译。
 */
export type LibraryError =
  | string
  | { key: 'activateFailed' | 'uploadVersionFailed' | 'uploadFailed' }
  | { key: 'deleteFailed'; failed: number }
