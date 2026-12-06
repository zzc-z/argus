'use client'

import dynamic from 'next/dynamic'
import { useSearchParams } from 'next/navigation'
import { Suspense, useState } from 'react'
import { useTranslations } from 'use-intl'
import { SourcePreview } from '@/components/argus'
import { Toolbar } from '@/components/shell'
import {
  activateSource,
  deleteSource,
  uploadSource,
  uploadSourceVersion,
  type SourceV,
} from '@/lib/api/sources'

import { LibraryBatchBar } from './components/LibraryBatchBar'
import { LibraryEmptyState } from './components/LibraryEmptyState'
import { LibraryFilterBar } from './components/LibraryFilterBar'
import { LibraryPager } from './components/LibraryPager'
import { LibraryRow } from './components/LibraryRow'
import { LibraryListSkeleton } from './components/LibrarySkeleton'
import { VersionChoiceDialog } from './components/VersionChoiceDialog'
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
import { PAGE_SIZE, type LibraryFocus } from './lib/locate'
import { useLibrarySources } from './lib/useLibrarySources'
import { useLocateSource } from './lib/useLocateSource'

// 添加资料弹窗带着拖放、轮询和动画，进页面时用不到：点「添加资料」才下载。
// ssr:false——它只在客户端交互后才出现。
const AddSourceDialog = dynamic(
  () => import('./components/AddSourceDialog').then((mod) => mod.AddSourceDialog),
  { ssr: false },
)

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
  // useSearchParams 要求在 Suspense 边界内，否则整条路由无法静态预渲染。
  return (
    <Suspense fallback={null}>
      <LibraryScreen />
    </Suspense>
  )
}

function LibraryScreen() {
  const t = useTranslations('library.page')
  // `?source=<id>`：从报告等处跳来时定位到这份资料。参数保留在 URL 里，不清。
  const searchParams = useSearchParams()
  const sourceParam = searchParams.get('source')
  // `&preview=1`：定位后顺手打开这份资料的预览。
  const autoPreview = searchParams.get('preview') === '1'
  // `&chunk=<chunk_id>`：预览里高亮这个被引切片（只在自动打开预览时用）。
  const chunkParam = searchParams.get('chunk')
  const previewChunkId = chunkParam !== null && /^\d+$/.test(chunkParam) ? Number(chunkParam) : null
  // 预览状态：关闭只把 open 设 false、保留 sourceId，抽屉退场时内容不会闪空。
  const [preview, setPreview] = useState<{ sourceId: number | null; chunkId: number | null; open: boolean }>({
    sourceId: null,
    chunkId: null,
    open: false,
  })
  const openPreview = (sourceId: number, chunkId: number | null = null) =>
    setPreview({ sourceId, chunkId, open: true })
  const [dialogOpen, setDialogOpen] = useState(false)
  // 添加资料弹窗开着时它有自己的逐条轮询，列表轮询让开。
  const { sources, loading, errorText, setErrorText, refresh } = useLibrarySources(dialogOpen)
  // **字符串**：勾选集合存的是分组 key（`g<group_id>` / `s<id>`）。
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set())
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [typeFilter, setTypeFilter] = useState<TypeFilterKey>('all')
  const [sortKey, setSortKey] = useState<SortKey>('recent')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  // 添加资料弹窗的代码按需下载：第一次打开时才挂载，之后常驻（保留关闭动画
  // 与它自己「关闭即停轮询」的 effect）。
  const [dialogMounted, setDialogMounted] = useState(false)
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
  const groups = groupSources(sources)
  const visibleGroups = sortGroups(
    filterGroups(groups, { status: statusFilter, type: typeFilter, search }),
    sortKey,
  )

  // 加载失败时 sources 是空的，不能据此判「资料不在了」，等加载成功再定位。
  const { focus, sourceMissing, clearFocus } = useLocateSource({
    sourceParam,
    autoPreview,
    previewChunkId,
    openPreview,
    ready: !loading && errorText === null,
    groups,
    visibleGroups,
    sortKey,
    resetFilters: () => {
      setStatusFilter('all')
      setTypeFilter('all')
      setSearch('')
    },
    setPage,
  })

  // 用户自己翻页、改筛选 / 排序 / 搜索：定位到此为止，别再把他拉回去。
  const changePage = (next: number) => {
    clearFocus()
    setPage(next)
  }
  const changeStatus = (next: StatusFilter) => {
    clearFocus()
    setStatusFilter(next)
  }
  const changeType = (next: TypeFilterKey) => {
    clearFocus()
    setTypeFilter(next)
  }
  const changeSort = (next: SortKey) => {
    clearFocus()
    setSortKey(next)
  }
  const changeSearch = (next: string) => {
    clearFocus()
    setSearch(next)
  }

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
    setErrorText(failed === 0 ? null : { key: 'deleteFailed', failed })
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
      setErrorText(err instanceof Error ? err.message : { key: 'activateFailed' })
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
      setErrorText(err instanceof Error ? err.message : { key: 'uploadVersionFailed' })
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
        setErrorText(err instanceof Error ? err.message : { key: 'uploadFailed' })
      }
    }
    /* oxlint-enable eslint/no-await-in-loop, react-doctor/async-await-in-loop */
    await refresh()
  }

  const openDialog = () => {
    setDialogMounted(true)
    setDialogOpen(true)
  }

  return (
    <div className="flex min-h-full flex-col">
      <Toolbar
        title={t('title')}
        search
        searchPlaceholder={t('searchPlaceholder')}
        searchValue={search}
        addLabel={t('add')}
        onAdd={openDialog}
        onSearch={changeSearch}
      />

      {/* 定位结果的读屏播报。区域常驻、只换文字，读屏才会可靠地念出来。 */}
      <output className="sr-only">{focus ? t('located', { title: focus.title }) : ''}</output>

      <LibraryBody
        sources={sources}
        pageGroups={pageGroups}
        page={currentPage}
        pageCount={pageCount}
        onPageChange={changePage}
        loading={loading}
        errorText={errorText ?? (sourceMissing ? t('sourceMissing') : null)}
        focus={focus}
        selectedKeys={selectedKeys}
        statusFilter={statusFilter}
        typeFilter={typeFilter}
        sortKey={sortKey}
        onStatusChange={changeStatus}
        onTypeChange={changeType}
        onSortChange={changeSort}
        onToggleCheck={toggleCheck}
        onSelectAll={selectAll}
        onClearSelection={clearSelection}
        onDeleteSelected={deleteSelected}
        onActivate={onActivate}
        onUploadVersion={onUploadVersion}
        onPreview={openPreview}
        onUploadFiles={uploadFiles}
        onOpenDialog={openDialog}
      />

      <SourcePreview
        sourceId={preview.sourceId}
        {...(preview.chunkId !== null ? { highlightChunkId: preview.chunkId } : {})}
        open={preview.open}
        onClose={() => setPreview((prev) => ({ ...prev, open: false }))}
      />

      {dialogMounted ? (
        <AddSourceDialog
          open={dialogOpen}
          onClose={() => {
            setDialogOpen(false)
            // 弹窗里刚加的资料要出现在列表上——不刷新的话用户关掉弹窗
            // 看不到新资料，以为没加成功。
            refresh().catch(() => null)
          }}
        />
      ) : null}

      {pendingVersion ? (
        <VersionChoiceDialog
          pending={pendingVersion}
          onActivate={onActivate}
          onSettled={() => {
            refresh().catch(() => null)
          }}
          onDismiss={() => setPendingVersion(null)}
        />
      ) : null}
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
  focus,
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
  onPreview,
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
  focus: LibraryFocus | null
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
  onPreview: (sourceId: number) => void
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
          focus={focus}
          selectedKeys={selectedKeys}
          onToggleCheck={onToggleCheck}
          onActivate={onActivate}
          onUploadVersion={onUploadVersion}
          onPreview={onPreview}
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
  focus,
  selectedKeys,
  onToggleCheck,
  onActivate,
  onUploadVersion,
  onPreview,
}: {
  loading: boolean
  visibleGroups: SourceGroup[]
  focus: LibraryFocus | null
  selectedKeys: Set<string>
  onToggleCheck: (groupKey: string) => void
  onActivate: (sourceId: number) => void
  onUploadVersion: (sourceId: number, file: File) => void
  onPreview: (sourceId: number) => void
}) {
  const t = useTranslations('library.page')
  if (loading) {
    return <LibraryListSkeleton />
  }

  if (visibleGroups.length === 0) {
    /* 「库里本来就没有」和「筛选后没有」必须分开说：后者给不出
       「上传资料」的建议——用户已经有资料了，他需要的是清筛选。 */
    return (
      <p className="mt-8 text-center text-[13px] text-body-secondary">
        {t('noMatch')}
      </p>
    )
  }

  return (
    <ul
      aria-label={t('listLabel')}
      data-selecting={selectedKeys.size > 0}
      className={`group/list m-0 mt-3.5 list-none rounded-card bg-surface p-1 ${LIST_SHADOW}`}
    >
      {visibleGroups.map((group, index) => {
        const focused = focus?.groupKey === group.key
        return (
          <LibraryRow
            key={group.key}
            group={group}
            index={index}
            checked={selectedKeys.has(group.key)}
            focused={focused}
            focusVersionId={focused ? focus.versionId : undefined}
            onToggleCheck={onToggleCheck}
            onActivate={onActivate}
            onUploadVersion={onUploadVersion}
            onPreview={onPreview}
          />
        )
      })}
    </ul>
  )
}
