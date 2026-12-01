'use client'

import { useEffect, useRef, useState } from 'react'

import { fetchSource } from '@/lib/api/sources'

/** 新版本的处理进度（选择弹窗用）。 */
type VersionProgress = 'processing' | 'indexed' | 'failed'

/** 轮询间隔。与添加资料弹窗的队列轮询同一节奏。 */
const VERSION_POLL_MS = 1500

/**
 * 轮询一个新版本直到终态，返回停止函数（给 effect 当 cleanup）。
 *
 * 自调度：请求完成后才排下一拍，不堆叠；到 indexed / failed 自然结束。
 */
function pollVersion(
  id: number,
  onDone: (state: 'indexed' | 'failed', reason: string) => void,
): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | null = null
  const controller = new AbortController()
  const stop = () => {
    stopped = true
    controller.abort()
    if (timer !== null) clearTimeout(timer)
  }
  const tick = async (target: number) => {
    try {
      const fresh = await fetchSource(target, controller.signal)
      if (stopped) return
      if (fresh.status === 'indexed' || fresh.status === 'failed') {
        onDone(fresh.status, fresh.error_message ?? '')
        return
      }
    } catch {
      // 单次轮询失败不打断——下一拍再试。停止时 abort 抛的错也落在这里。
      if (stopped) return
    }
    // tick 内部吞掉所有错误，不会 reject。
    timer = setTimeout(() => {
      tick(target).catch(() => null)
    }, VERSION_POLL_MS)
  }
  tick(id).catch(() => null)
  return stop
}

/**
 * 上传新版本后的选择弹窗。
 *
 * 新版本**不会自动生效**（后端 `auto_activate=false`），所以必须让用户
 * 明确选一次：「设为生效版」还是「先放着」。不提示的话，用户会以为刚
 * 上传的内容已经能被检索到了——实际检索的还是旧版。
 *
 * ## 为什么要等索引建好
 *
 * 上传接口立刻返回 `status: pending`（摄取在后台跑），而后端对**没建好
 * 索引**的版本激活返回 409。所以「设为生效版」要等这个版本 `indexed`
 * 才能点——否则用户上传完马上点，几乎必然失败。
 *
 * 只在有待决版本时才挂载（父级条件渲染）：挂载即开始轮询，卸载（点任一
 * 按钮后父级清掉 pending）由 effect 的 cleanup 停掉。
 */
export function VersionChoiceDialog({
  pending,
  onActivate,
  onSettled,
  onDismiss,
}: {
  pending: { versionId: number; title: string }
  onActivate: (sourceId: number) => Promise<void>
  /** 新版本到终态（建好索引 / 失败）时调用——列表上那一行要跟着刷新。 */
  onSettled: () => void
  onDismiss: () => void
}) {
  const busyRef = useRef(false)
  const [progress, setProgress] = useState<{ id: number; state: VersionProgress; reason: string }>({
    id: -1,
    state: 'processing',
    reason: '',
  })
  // onSettled 每次渲染都是新函数；放进依赖会让轮询链每拍重建。用 ref 读最新的。
  const onSettledRef = useRef(onSettled)
  useEffect(() => {
    onSettledRef.current = onSettled
  })

  const { versionId } = pending

  useEffect(
    () =>
      pollVersion(versionId, (state, reason) => {
        setProgress({ id: versionId, state, reason })
        onSettledRef.current()
      }),
    [versionId],
  )

  // 进度属于哪一个版本要对上——连续上传两个版本时，上一个的结果不能
  // 套到这一个头上。
  const state: VersionProgress = progress.id === pending.versionId ? progress.state : 'processing'

  const activate = async () => {
    // 双击会发两次 PATCH——第二个会 409（版本已经生效）。这里挡一下。
    if (busyRef.current) return
    busyRef.current = true
    await onActivate(pending.versionId)
    busyRef.current = false
    onDismiss()
  }

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="version-choice-title"
      className="fixed top-1/2 left-1/2 m-0 w-[360px] -translate-x-1/2 -translate-y-1/2 rounded-[16px] border-0 bg-panel/95 px-5 py-4 shadow-popover backdrop-blur-[40px]"
    >
      <h2 id="version-choice-title" className="m-0 text-[15px] font-semibold">
        新版本已上传
      </h2>
      <p aria-live="polite" className="mt-1.5 mb-0 text-[13px] leading-[19px] text-body-secondary">
        {VERSION_MESSAGE[state](pending.title, progress.reason)}
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <button
          type="button"
          onClick={onDismiss}
          className="h-8 rounded-pill bg-black/[0.05] px-3.5 text-[13px] text-title"
        >
          {state === 'failed' ? '知道了' : '先放着'}
        </button>
        {state === 'failed' ? null : (
          <button
            type="button"
            onClick={activate}
            disabled={state !== 'indexed'}
            className="h-8 rounded-pill bg-btn-primary px-4 text-[13px] font-medium text-btn-primary-text disabled:opacity-40"
          >
            设为生效版
          </button>
        )}
      </div>
    </dialog>
  )
}

/** 三种进度下弹窗说的话。查表而不是嵌套三元。 */
const VERSION_MESSAGE: Record<VersionProgress, (title: string, reason: string) => string> = {
  processing: (title) =>
    `「${title}」的新版本正在建立检索索引，建好后就能设为生效版。也可以先放着，之后在版本列表里切换。`,
  indexed: (title) =>
    `「${title}」的新版本已经建好检索索引。要现在就设为生效版吗？设了之后，研究就会检索新版本。`,
  failed: (title, reason) =>
    reason
      ? `「${title}」的新版本没能处理成功：${reason}。生效版仍是原来那一版。`
      : `「${title}」的新版本没能处理成功。生效版仍是原来那一版。`,
}
