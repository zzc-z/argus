'use client'

import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, m, type Variants } from 'motion/react'
import { X } from 'lucide-react'
import { useTranslations } from 'use-intl'

import { ApiError, isUnauthorized } from '@/lib/api/client'
import {
  createSourceFromUrl,
  fetchSources,
  fetchSource,
  uploadSource,
  type SourceV,
} from '@/lib/api/sources'
import { EASE } from '@/lib/motion'
import { QueueMonitor } from '../QueueMonitor'
import { UploadDropZone } from '../UploadDropZone'
import { UrlRssTabs } from '../UrlRssTabs'
import { toQueueRow } from '../../lib/queueTypes'
import { BTN_SECONDARY, DIALOG_SHADOW, FOCUS_RING } from '../../lib/styles'

/** 遮罩淡入 0.2s；弹窗上移 10px + 轻微放大淡入 0.26s（设计稿 dimIn / sheetIn）。 */
const DIM_VARIANTS: Variants = { hidden: { opacity: 0 }, visible: { opacity: 1 } }
const SHEET_VARIANTS: Variants = {
  hidden: { opacity: 0, y: 10, scale: 0.985 },
  visible: { opacity: 1, y: 0, scale: 1 },
}

/** 轮询间隔。后端摄取分 6 个阶段，每阶段提交一次；1.5s 足够跟上也够省。 */
const POLL_MS = 1500

export interface AddSourceDialogProps {
  /** 是否打开。 */
  open: boolean
  /** 关闭。 */
  onClose: () => void
}

/**
 * 「添加资料」弹窗。
 *
 * 设计稿 `LibAdd.dc.html`：遮罩 + 玻璃弹窗，上方是标题与说明，中间是拖放区
 * 与网址导入，下面是处理队列，底部是「完成」。
 *
 * ## 队列显示的是**全库**的摄取记录
 *
 * 不是「本次会话上传的」——用户在别的标签页上传、或摄取途中刷新页面，
 * 库里那些「正在切片」的资料也得显示。所以打开时拉一次全量，且**不按状态
 * 过滤**（已完成的也留着：只显示未完成的等于用户传完、刷新一下列表就空了，
 * 看起来像没传成功）。
 */
export function AddSourceDialog({ open, onClose }: AddSourceDialogProps) {
  // 原始 `SourceV` 而非展示行：轮询要按 id 逐个更新，映射留到渲染时做。
  const [sources, setSources] = useState<SourceV[]>([])
  const [busy, setBusy] = useState(false)
  // 上传错误归 dropzone 自己报，URL 错误归表单自己报——所以这里只留一个
  // state 给**上传**用。URL 错误由 UrlRssTabs 内部渲染（它离输入框更近，
  // 用户不用眼睛来回扫）。
  // 存文件名与后端消息（空串 = 没有消息），文案在渲染处按当前语言拼（PITFALLS §43）。
  const [uploadErrors, setUploadErrors] = useState<{ name: string; message: string }[]>([])
  /** 初次加载失败。空字符串表示没出错。 */
  const [loadError, setLoadError] = useState<string | null>(null)
  const t = useTranslations('library.addDialog')
  /** URL 提交失败。空串 = 没有后端消息，兜底文案在渲染处取。 */
  const [urlError, setUrlError] = useState<string | null>(null)

  // 挂载时先拉一次全量。**队列不能只装本次会话上传的**：用户在
  // 另一个标签页上传、或摄取途中刷新页面，库里那些「正在切片」的资料
  // 就再也不会出现在这里——用户会以为上传丢了。
  useEffect(() => {
    const controller = new AbortController()
    // 请求返回时组件可能已经卸载（或弹窗已经关了）——那时的 setState
    // 写的是一份没人看的队列，还可能覆盖掉新弹窗里的数据。
    let cancelled = false

    async function load() {
      try {
        const list = await fetchSources(controller.signal)
        if (cancelled) return
        setLoadError(null)
        // **不按状态过滤**。这里显示的是「我这批资料的摄取记录」，
        // 已完成的也要留着——只显示未完成的等于用户传完、刷新一下，
        // 列表就空了，看起来像没传成功。
        // 只有「正在处理」的才需要轮询，那件事由下面的定时器负责。
        setSources(list.items.toSorted((a, b) => (a.created_at < b.created_at ? 1 : -1)))
      } catch (err: unknown) {
        // **只吞 401**——那是「没登录」，由布局层的 AuthGuard 处理（它会
        // 把页面换成登录入口，这里报不报都一样）。
        //
        // 其余错误（500、网络挂、后端发版重启）**必须报**：原来这里
        // `.catch(() => undefined)` 吞掉一切，后端一挂队列就静默变空，
        // 用户看到的正是「我刚传的文件不见了」——因为他确实传过。
        if (isUnauthorized(err)) return
        if (cancelled) return
        setLoadError(err instanceof ApiError ? err.message : '')
      }
    }

    if (open) {
      void load()
    }

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [open])

  // 轮询：每份未完成的资料一条独立的自调度链。
  //
  // ## 为什么不「固定间隔 + 遍历所有 pending id」
  //
  // 那种写法（setInterval 每 1.5s 对每个 pending id 各发一个请求）有两个
  // 叠加的问题：
  //
  // 1. **请求会堆叠**。后端正满负荷解析 20 份 PDF 时，单次 fetchSource
  //    可能要好几秒——但定时器不管上一个请求回没回来，照发不误。稳态下
  //    20 份资料能同时挂着 40+ 个在途请求，每个都要开 DB session 查库。
  //    UI 上看不出异常，只是后端 QPS 悄悄涨一个量级。
  // 2. **定时器永不停**。setInterval 一旦建成就跑到组件卸载，与 pending
  //    列表无关——全部 indexed/failed 之后它还在空转。
  //
  // 改成自调度链后：请求**完成后**才安排下一拍，慢请求自动把节奏拉慢，
  // 不可能堆叠；pending 集合空了链就自然终止。
  //
  // ## 为什么每个 id 一条链，而不是一条链轮询所有 id
  //
  // 一条链串行轮询所有 id 时，第 N 个 id 的状态要等前 N-1 个跑完才更新
  // ——10 份资料时最后一个要等 15 秒。每条链独立，最坏延迟是 1 个 RTT。
  //
  // ## ref 存「正在轮询的 id 集合」
  //
  // 用 ref 而不是把 id 列表放进依赖：列表每次渲染都是新数组，写进 deps
  // 会让 effect 每拍重建（等于没节流）；写成 `pendingIds.join(',')` 能过
  // lint 但闭包捕获的是**首次**那份列表——上传第二份资料后它就再也不会
  // 被轮询到。
  const pollingRef = useRef(new Map<number, () => void>())

  // 在 **effect 里**同步（不是渲染期写 ref——那在并发渲染下会拿到
  // 未提交的队列），定时器读 ref 拿到的永远是最近一次提交后的值。
  //
  // **弹窗关闭时停掉所有链**：这个组件是常驻的（`open` 只控制内部内容
  // 的条件渲染，组件本身一直在），所以卸载时的清理帮不上忙。少了这一
  // 支，用户传完资料关掉弹窗，后台仍每 1.5s 打一批 fetchSource——
  // 弹窗没了，流量还在。
  useEffect(() => {
    if (!open) {
      stopAllChains(pollingRef.current)
      return
    }
    syncPollingChains(pollingRef, sources, setSources)
  }, [sources, open])

  // 组件卸载时停掉所有链——否则 setState 打在已卸载组件上。
  useEffect(() => {
    const chains = pollingRef.current
    return () => {
      for (const stop of chains.values()) stop()
      chains.clear()
    }
  }, [])

  const handleFiles = async (files: File[]) => {
    if (files.length === 0) return
    setBusy(true)
    setUploadErrors([])
    /* oxlint-disable eslint/no-await-in-loop, react-doctor/async-await-in-loop --
       **刻意串行上传**：后端 `upload_source` 一次只接一个文件，并发只是把
       N 个请求同时打出去，没有收益；串行还能保证队列里的顺序与用户
       拖进来的顺序一致。 */
    for (const file of files) {
      try {
        const created = await uploadSource(file)
        setSources((prev) => [created, ...prev])
      } catch (err) {
        // 逐条上报而不是第一批失败就停：用户传 5 个文件，前 2 个
        // 不支持不代表后 3 个也不行。
        //
        // **累积而不是覆盖**：`setUploadError` 每次都冲掉上一条，用户
        // 传 5 个文件、3 个失败时只看得见最后一个的错，前两个无声无息。
        // 现在每条失败都留在一份列表里，全部列出来。
        //
        // `ApiError.message` 已经带上后端的 `detail`（client.ts 里合并过），
        // ApiError 上没有独立的 detail 字段。
        const message = err instanceof ApiError ? err.message : ''
        setUploadErrors((prev) => [...prev, { name: file.name, message }])
      }
    }
    setBusy(false)
  }

  const handleUrl = async (input: { url: string; title: string }) => {
    setBusy(true)
    setUrlError(null)
    try {
      const created = await createSourceFromUrl({
        url: input.url,
        title: input.title,
        source_type: 'html',
      })
      setSources((prev) => [created, ...prev])
    } catch (err) {
      // 同步失败（422 title/url 不合法、401）只能在这里报——请求根本没建源，
      // 队列里没有对应行。抓取失败是异步的，落在队列的 error_message 上。
      setUrlError(err instanceof ApiError ? err.message : '')
    } finally {
      setBusy(false)
    }
  }

  const queue = sources.map(toQueueRow)

  return (
    <AnimatePresence>
      {open ? (
        <m.div
          key="dim"
          variants={DIM_VARIANTS}
          initial="hidden"
          animate="visible"
          exit="hidden"
          transition={{ duration: 0.2 }}
          // 左侧让出侧边栏的 228px：弹窗居中在内容面板上，不是整个窗口。
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/[0.24] py-10 pl-sidebar dark:bg-black/50"
        >
          <m.dialog
            open
            aria-modal="true"
            aria-labelledby="add-source-title"
            variants={SHEET_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="hidden"
            transition={{ duration: 0.26, ease: EASE }}
            // `static`：`<dialog open>` 的 UA 样式是 `position: absolute` +
            // `margin: auto`，在 flex 容器里会被推到左边。改回 static 让它
            // 走 flex 居中。
            className={`static m-0 flex max-h-full w-[680px] flex-col overflow-hidden rounded-panel border-0 bg-panel/95 p-0 text-title backdrop-blur-[40px] backdrop-saturate-170 ${DIALOG_SHADOW}`}
          >
            <header className="flex items-start gap-3 pt-[18px] pr-[18px] pl-[22px]">
              <div className="flex-1">
                <h2
                  id="add-source-title"
                  className="m-0 text-[17px] leading-6 font-semibold tracking-[-0.01em]"
                >
                  {t('title')}
                </h2>
                <p className="mt-0.5 mb-0 text-[13px] leading-[19px] text-body-secondary">
                  {t('subtitle')}
                </p>
              </div>
              <button
                type="button"
                aria-label={t('close')}
                onClick={onClose}
                className={`flex h-7 w-7 items-center justify-center rounded-full bg-muted text-control ${FOCUS_RING}`}
              >
                <X size={13} strokeWidth={2.4} aria-hidden="true" />
              </button>
            </header>

            <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-[22px] pt-3.5 pb-1">
              <UploadDropZone onFilesSelected={handleFiles} />
              <UrlRssTabs
                onSubmit={handleUrl}
                submitting={busy}
                error={urlError === '' ? t('urlFailed') : urlError}
              />
              {uploadErrors.length > 0 ? (
                <div role="alert" className="flex flex-col gap-1">
                  {uploadErrors.map(({ name, message }) => (
                    <p key={`${name}\n${message}`} className="m-0 text-[12.5px] text-caution">
                      {t('fileError', { name, message: message || t('uploadFailed') })}
                    </p>
                  ))}
                </div>
              ) : null}
              {loadError === null ? null : (
                <p role="alert" className="m-0 text-[12.5px] text-caution">
                  {loadError ? t('loadFailedWithDetail', { detail: loadError }) : t('loadFailed')}
                </p>
              )}
              <QueueMonitor
                items={queue}
                onFilesSelected={handleFiles}
                onViewInLibrary={onClose}
              />
            </div>

            <footer className="mt-3 flex items-center gap-3 border-t-[0.5px] border-divider py-3 pr-[18px] pl-[22px]">
              <span className="flex-1 text-[12.5px] text-body-secondary">
                {t('footer')}
              </span>
              <button
                type="button"
                onClick={onClose}
                className={`h-8 rounded-pill px-4 text-[13px] font-medium ${BTN_SECONDARY} ${FOCUS_RING}`}
              >
                {t('done')}
              </button>
            </footer>
          </m.dialog>
        </m.div>
      ) : null}
    </AnimatePresence>
  )
}

/**
 * 同步轮询链：停掉不再需要的、为新出现的启动。
 *
 * 放在组件外（而不是内联在 effect 里）是为了让 effect 只做「同步」——
 * 链的创建与销毁是独立的职责，混在一起会让依赖数组很难读。
 */
/** 停掉所有轮询链并清空。弹窗关闭时与组件卸载时都调它。 */
function stopAllChains(chains: Map<number, () => void>): void {
  for (const stop of chains.values()) stop()
  chains.clear()
}

function syncPollingChains(
  pollingRef: React.RefObject<Map<number, () => void>>,
  sources: readonly SourceV[],
  setSources: React.Dispatch<React.SetStateAction<SourceV[]>>,
) {
  const pending = new Set<number>()
  for (const source of sources) {
    if (source.status !== 'indexed' && source.status !== 'failed') pending.add(source.id)
  }

  // 停掉已经不需要轮询的（已 indexed / failed，或被删了）
  for (const [id, stop] of pollingRef.current) {
    if (!pending.has(id)) {
      stop()
      pollingRef.current.delete(id)
    }
  }
  // 为新出现的启动轮询
  for (const id of pending) {
    if (!pollingRef.current.has(id)) {
      pollingRef.current.set(id, startPolling(id, setSources))
    }
  }
}

/**
 * 启动一条轮询链。返回停止函数。
 *
 * 自调度：请求 → 等 POLL_MS → 再请求。**不在途就不发下一次**，
 * 这是与固定间隔写法的本质区别（见上方那段说明）。
 */
function startPolling(
  sourceId: number,
  setSources: React.Dispatch<React.SetStateAction<SourceV[]>>,
): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | null = null
  const controller = new AbortController()

  const tick = async () => {
    if (stopped) return
    try {
      const fresh = await fetchSource(sourceId, controller.signal)
      if (stopped) return
      setSources((prev) => prev.map((s) => (s.id === fresh.id ? fresh : s)))
      // 已经完成就别再排下一拍了——链自然终止
      if (fresh.status === 'indexed' || fresh.status === 'failed') {
        return
      }
    } catch {
      /* 单次轮询失败不打断整体——下一拍再试。真失败会在
         后端把 status 置成 failed 并带 error_message。 */
      if (stopped) return
    }
    timer = setTimeout(() => {
      void tick()
    }, POLL_MS)
  }

  timer = setTimeout(() => {
    void tick()
  }, POLL_MS)

  return () => {
    stopped = true
    controller.abort()
    if (timer !== null) clearTimeout(timer)
  }
}
