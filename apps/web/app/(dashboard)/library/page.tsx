'use client'

import { useEffect, useRef, useState } from 'react'
import { m } from 'motion/react'
import { Toolbar } from '@/components/shell'
import { staggerContainer } from '@/lib/motion'
import { ApiError } from '@/lib/api/client'
import {
  activateSource,
  deleteSource,
  fetchSource,
  fetchSources,
  uploadSource,
  uploadSourceVersion,
  type SourceV,
} from '@/lib/api/sources'

import { AddSourceDialog } from './components/AddSourceDialog'
import { LibraryBatchBar } from './components/LibraryBatchBar'
import { LibraryEmptyState } from './components/LibraryEmptyState'
import { LibraryFilterBar } from './components/LibraryFilterBar'
import { LibraryPager } from './components/LibraryPager'
import { LibraryRow } from './components/LibraryRow'
import { LIST_SHADOW } from './lib/styles'
import {
  filterGroups,
  groupSources,
  sortGroups,
  type SortKey,
  type SourceGroup,
  type StatusFilter,
  type TypeFilterKey,
} from './lib/libraryTypes'

/**
 * 资料库页。
 *
 * 视觉规格来自设计稿 `docs/design/handoff/screens/library/LibList.dc.html`
 * （列表）、`LibEmpty.dc.html`（空状态）、`LibBatch.dc.html`（批量删除）、
 * `LibAdd.dc.html`（添加资料弹窗）。
 *
 * ## 与旧页面的差别
 *
 * 旧版是**后台表格**（PlainTable + 侧栏筛选 + 表格分页），这一版是
 * **可以逐行展开的文件列表**。数据逻辑（fetch / 筛选 / 批量删除 / 错误提示）
 * 全部保留，只换展示层。
 *
 * ## 一行 = 一份资料（不是一行 = 一个版本）
 *
 * 后端 `GET /sources` 返回的是**每个版本一行**（`Source.list_owned` 明确
 * 包含归档旧版）。设计稿的列表是「一份资料一行，展开看版本」——所以前端
 * 按 `group_id` 把行收成组（见 `lib/libraryTypes.ts` 的 `groupSources`）。
 */
export default function LibraryPage() {
  // 存的是**后端对象**而非展示行：筛选与统计都要原始 status / source_type，
  // 映射后的展示态反推不回去。
  const [sources, setSources] = useState<SourceV[]>([])
  const [loading, setLoading] = useState(true)
  const [errorText, setErrorText] = useState<string | null>(null)
  // **字符串**：勾选集合存的是分组 key（`g<group_id>` / `s<id>`）。
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set())
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [typeFilter, setTypeFilter] = useState<TypeFilterKey>('all')
  const [sortKey, setSortKey] = useState<SortKey>('recent')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [dialogOpen, setDialogOpen] = useState(false)
  /**
   * 上传新版本后的待决项：`{ versionId, title }`。
   *
   * 新版本**不会自动生效**（后端 `auto_activate=false`），所以前端必须
   * 让用户选「设为生效版」还是「先放着」——不提示的话，用户会以为上传
   * 的新内容已经被检索到了。
   */
  const [pendingVersion, setPendingVersion] = useState<{
    versionId: number
    title: string
  } | null>(null)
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
        if (!(err instanceof ApiError && err.status === 401)) {
          setErrorText(err instanceof Error ? err.message : '加载资料失败')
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
  // 弹窗开着时它有自己的逐条轮询，这里让开，避免两边同时打请求。
  const hasProcessing = sources.some((s) => s.status !== 'indexed' && s.status !== 'failed')
  const shouldPoll = hasProcessing && !dialogOpen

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
      } catch {
        // 单次失败不打断：下一拍再试。真失败会落在资料自己的 status 上。
        if (controller.signal.aborted) return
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

  const groups = groupSources(sources)
  const visibleGroups = sortGroups(
    filterGroups(groups, { status: statusFilter, type: typeFilter, search }),
    sortKey,
  )

  // 分页在前端做（后端一次返回全部）；筛选后页数变少时回落到最后一页。
  const pageCount = Math.max(1, Math.ceil(visibleGroups.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageGroups = visibleGroups.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  const toggleCheck = (groupKey: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(groupKey)) next.delete(groupKey)
      else next.add(groupKey)
      return next
    })
  }

  // 「全选本页」：只选当前页的行。
  const selectAll = () => {
    setSelectedKeys(new Set(pageGroups.map((g) => g.key)))
  }

  const clearSelection = () => {
    setSelectedKeys(new Set())
  }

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
      setErrorText(err instanceof Error ? err.message : '加载资料失败')
    }
  }

  /**
   * 批量删除。
   *
   * 逐条串行而不是 `Promise.all`：并发删时任意一条失败会让整个 all
   * reject，已成功的那些却无从得知，用户只看到「什么都没删」。串行能
   * 精确报出「删了几份、失败几份」。
   */
  const deleteSelected = async () => {
    const keys = [...selectedKeys]
    if (keys.length === 0) return

    setErrorText(null)
    // 勾选的是「这份资料」，不是「这个版本」——先按 key 找到组。
    const byKey = new Map<string, SourceGroup>()
    for (const group of groups) byKey.set(group.key, group)

    let failed = 0
    /* oxlint-disable eslint/no-await-in-loop, react-doctor/async-await-in-loop --
       **刻意串行**：并发删时任意一条失败会让整个 all reject，已成功的那些
       却无从得知，用户只看到「什么都没删」。串行能精确报出「删了几份、
       失败几份」。 */
    for (const key of keys) {
      const group = byKey.get(key)
      if (!group) continue
      try {
        // 删的是**组内所有版本**：只删代表版会让组里剩下旧版，它接管生效
        // 位——用户以为删干净了，结果这份资料还在库里。
        for (const version of group.versions) {
          await deleteSource(version.id)
        }
      } catch {
        failed += 1
      }
    }
    /* oxlint-enable eslint/no-await-in-loop, react-doctor/async-await-in-loop */
    setErrorText(failed === 0 ? null : `${failed} 份删除失败，其余已删除`)
    clearSelection()
    await refresh()
  }

  const onActivate = async (sourceId: number) => {
    setErrorText(null)
    try {
      await activateSource(sourceId)
    } catch (err) {
      // 失败要说出来——「点了没反应」会让用户以为按钮坏了，
      // 而实际是后端拒绝了或网络挂了。
      setErrorText(err instanceof Error ? err.message : '切换生效版本失败')
      return
    }
    await refresh()
  }

  /**
   * 上传新版本。
   *
   * 上传后**不自动生效**（后端 `auto_activate=false`），所以弹一个选择：
   * 「设为生效版」还是「先放着」。这是用户明确要求的交互。
   */
  const onUploadVersion = async (sourceId: number, file: File) => {
    setErrorText(null)
    try {
      const created = await uploadSourceVersion(sourceId, file)
      setPendingVersion({ versionId: created.id, title: created.title })
      await refresh()
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : '上传新版本失败')
    }
  }

  /** 空状态里的「选择文件」：直接上传。 */
  const uploadFiles = async (files: File[]) => {
    if (files.length === 0) return
    setErrorText(null)
    /* oxlint-disable eslint/no-await-in-loop, react-doctor/async-await-in-loop --
       串行上传：后端 `upload_source` 一次只接一个文件，并发没有收益。 */
    for (const file of files) {
      try {
        await uploadSource(file)
      } catch (err) {
        setErrorText(err instanceof Error ? err.message : '上传失败')
      }
    }
    /* oxlint-enable eslint/no-await-in-loop, react-doctor/async-await-in-loop */
    await refresh()
  }

  return (
    <div className="flex min-h-full flex-col">
      <Toolbar
        title="资料库"
        search
        searchPlaceholder="搜索资料名称"
        addLabel="添加资料"
        onAdd={() => setDialogOpen(true)}
        onSearch={setSearch}
      />

      <LibraryBody
        sources={sources}
        pageGroups={pageGroups}
        page={currentPage}
        pageCount={pageCount}
        onPageChange={setPage}
        loading={loading}
        errorText={errorText}
        selectedKeys={selectedKeys}
        statusFilter={statusFilter}
        typeFilter={typeFilter}
        sortKey={sortKey}
        onStatusChange={setStatusFilter}
        onTypeChange={setTypeFilter}
        onSortChange={setSortKey}
        onToggleCheck={toggleCheck}
        onSelectAll={selectAll}
        onClearSelection={clearSelection}
        onDeleteSelected={deleteSelected}
        onActivate={onActivate}
        onUploadVersion={onUploadVersion}
        onUploadFiles={uploadFiles}
        onOpenDialog={() => setDialogOpen(true)}
      />

      <AddSourceDialog
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false)
          // 弹窗里刚加的资料要出现在列表上——不刷新的话用户关掉弹窗
          // 看不到新资料，以为没加成功。
          refresh().catch(() => null)
        }}
      />

      <VersionChoiceDialog
        pending={pendingVersion}
        onActivate={onActivate}
        onSettled={() => {
          refresh().catch(() => null)
        }}
        onDismiss={() => setPendingVersion(null)}
      />
    </div>
  )
}

/**
 * 列表区（空状态 / 有内容两条路）。
 *
 * 拆成独立组件是为了让「空状态」与「筛选后没有」这两条分支各自读起来
 * 是一条直线——它们的内容完全不同，塞在一个组件里会互相干扰。
 */
function LibraryBody({
  sources,
  pageGroups,
  page,
  pageCount,
  onPageChange,
  loading,
  errorText,
  selectedKeys,
  statusFilter,
  typeFilter,
  sortKey,
  onStatusChange,
  onTypeChange,
  onSortChange,
  onToggleCheck,
  onSelectAll,
  onClearSelection,
  onDeleteSelected,
  onActivate,
  onUploadVersion,
  onUploadFiles,
  onOpenDialog,
}: {
  sources: SourceV[]
  pageGroups: SourceGroup[]
  page: number
  pageCount: number
  onPageChange: (page: number) => void
  loading: boolean
  errorText: string | null
  selectedKeys: Set<string>
  statusFilter: StatusFilter
  typeFilter: TypeFilterKey
  sortKey: SortKey
  onStatusChange: (value: StatusFilter) => void
  onTypeChange: (value: TypeFilterKey) => void
  onSortChange: (value: SortKey) => void
  onToggleCheck: (groupKey: string) => void
  onSelectAll: () => void
  onClearSelection: () => void
  onDeleteSelected: () => void
  onActivate: (sourceId: number) => void
  onUploadVersion: (sourceId: number, file: File) => void
  onUploadFiles: (files: File[]) => void
  onOpenDialog: () => void
}) {
  const isEmpty = !loading && sources.length === 0

  if (isEmpty) {
    return (
      <div className="flex flex-1 flex-col px-5 pt-1.5 pb-5">
        {errorText ? (
          <p role="alert" className="mt-0 mb-2 text-[12.5px] text-caution">
            {errorText}
          </p>
        ) : null}
        <div className="min-h-0 flex-1">
          <LibraryEmptyState onFilesSelected={onUploadFiles} onOpenUrlImport={onOpenDialog} />
        </div>
      </div>
    )
  }

  return (
    // 有勾选时底部多留出批量条的高度：列表滚到底，最后一行能露在批量条上方。
    <div
      className={`relative flex flex-1 flex-col px-10 pt-2.5 ${selectedKeys.size > 0 ? 'pb-24' : 'pb-8'}`}
    >
      <div className="mx-auto w-full max-w-[1080px]">
        <LibraryFilterBar
          status={statusFilter}
          type={typeFilter}
          sort={sortKey}
          onStatusChange={onStatusChange}
          onTypeChange={onTypeChange}
          onSortChange={onSortChange}
        />

        {errorText ? (
          <p role="alert" className="mt-3 mb-0 text-[12.5px] text-caution">
            {errorText}
          </p>
        ) : null}

        <ListBody
          loading={loading}
          visibleGroups={pageGroups}
          selectedKeys={selectedKeys}
          onToggleCheck={onToggleCheck}
          onActivate={onActivate}
          onUploadVersion={onUploadVersion}
        />

        <LibraryPager page={page} pageCount={pageCount} onChange={onPageChange} />
      </div>

      <LibraryBatchBar
        selectedCount={selectedKeys.size}
        onSelectAll={onSelectAll}
        onClear={onClearSelection}
        onDelete={onDeleteSelected}
      />
    </div>
  )
}

/** 列表本身：加载中 / 筛选后为空 / 有内容。 */
function ListBody({
  loading,
  visibleGroups,
  selectedKeys,
  onToggleCheck,
  onActivate,
  onUploadVersion,
}: {
  loading: boolean
  visibleGroups: SourceGroup[]
  selectedKeys: Set<string>
  onToggleCheck: (groupKey: string) => void
  onActivate: (sourceId: number) => void
  onUploadVersion: (sourceId: number, file: File) => void
}) {
  if (loading) {
    return (
      <p className="mt-6 text-center text-[13px] text-body-secondary">加载中…</p>
    )
  }

  if (visibleGroups.length === 0) {
    /* 「库里本来就没有」和「筛选后没有」必须分开说：后者给不出
       「上传资料」的建议——用户已经有资料了，他需要的是清筛选。 */
    return (
      <p className="mt-8 text-center text-[13px] text-body-secondary">
        没有符合筛选条件的资料。放宽类型或状态条件即可看到更多。
      </p>
    )
  }

  return (
    <m.ul
      aria-label="资料列表"
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      data-selecting={selectedKeys.size > 0}
      className={`group/list m-0 mt-3.5 list-none rounded-card bg-surface p-1 ${LIST_SHADOW}`}
    >
      {visibleGroups.map((group) => (
        <LibraryRow
          key={group.key}
          group={group}
          checked={selectedKeys.has(group.key)}
          onToggleCheck={onToggleCheck}
          onActivate={onActivate}
          onUploadVersion={onUploadVersion}
        />
      ))}
    </m.ul>
  )
}

/** 每页行数。设计稿只画了 6 行示例，没给页大小 [未核实]；取 20。 */
const PAGE_SIZE = 20

/** 新版本的处理进度（选择弹窗用）。 */
type VersionProgress = 'processing' | 'indexed' | 'failed'

/** 轮询间隔。与添加资料弹窗的队列轮询同一节奏。 */
const VERSION_POLL_MS = 1500

/** 列表有资料在处理时的重拉间隔。与弹窗逐条轮询同一节奏。 */
const LIST_POLL_MS = 1500

/** 列表轮询最长持续多久（10 分钟）。正常摄取远短于此，超过多半是卡住了。 */
const LIST_POLL_MAX_MS = 10 * 60 * 1000

/**
 * 轮询一个新版本直到终态，返回停止函数（给 effect 当 cleanup）。
 *
 * 自调度：请求完成后才排下一拍，不堆叠；到 indexed / failed 自然结束。
 * `id` 为 null 时什么都不做，直接返回停止函数——让 effect 每条路径都
 * 返回同一种东西。
 */
function pollVersion(
  id: number | null,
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
  if (id != null) tick(id).catch(() => null)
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
 * 轮询与添加资料弹窗同一种写法：请求完成后才排下一拍（不堆叠），
 * 到终态自然结束，弹窗关闭即停。
 */
function VersionChoiceDialog({
  pending,
  onActivate,
  onSettled,
  onDismiss,
}: {
  pending: { versionId: number; title: string } | null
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

  const versionId = pending?.versionId ?? null

  useEffect(
    () =>
      pollVersion(versionId, (state, reason) => {
        if (versionId == null) return
        setProgress({ id: versionId, state, reason })
        onSettledRef.current()
      }),
    [versionId],
  )

  if (!pending) return null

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

/**
 * 拉全量资料。
 *
 * 单独抽出来是因为两处要用：首屏加载、之后的刷新（切换生效版 / 删除 /
 * 上传新版本之后都要重来一遍）。**不按状态过滤**——库里所有版本都返回，
 * 筛选是前端的事。
 */
async function loadSources(signal?: AbortSignal): Promise<SourceV[]> {
  const data = await fetchSources(signal)
  return data.items
}
