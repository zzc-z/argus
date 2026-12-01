'use client'

/**
 * 知识图谱 —— `/graph`（`?space=<id>` 打开时直接高亮那个研究空间）。
 *
 * 设计稿：`docs/design/proposals/new-modules.html` 的「知识图谱」画板（2026-11-29 评审通过）。
 * 研究与资料的引用关系画成节点图，左上角筛选、右侧看详情。
 * 加载中、失败、空状态等边界状态见 `docs/design/proposals/empty-states.html`。
 *
 * 数据在前端拼：最近若干份报告逐份取 `citations`，再加资料列表（补闲置资料）。
 * 一次返回全量关系的后端接口见 `docs/TODO-backend.md` BE-10。
 */

import { AnimatePresence } from 'motion/react'
import type { Route } from 'next'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useRef, useState, type Ref } from 'react'
import { useTranslations } from 'use-intl'

import { NoHit } from '@/components/argus'
import { Toolbar } from '@/components/shell'
import { PILL_GHOST } from '@/components/shell/styles'
import { useUser } from '@/lib/auth'
import { useSpaces, type Space } from '@/lib/research/spaces'

import { GhostGraph } from './components/GhostGraph'
import { GraphDetail } from './components/GraphDetail'
import { GraphEmptyCard } from './components/GraphEmptyCard'
import { GraphFailureCard } from './components/GraphFailureCard'
import { GraphFilters } from './components/GraphFilters'
import { GraphMessage } from './components/GraphMessage'
import { GraphProgressCard } from './components/GraphProgressCard'
import { GraphStage } from './components/GraphStage'
import { GraphView, type GraphViewHandle } from './components/GraphView'
import { IdleBanner } from './components/IdleBanner'
import { useBoardPrefs } from './lib/boardPrefs'
import { DETAIL_INSET, KIND_LABEL_KEY, researchKey, sourceKey, type GraphNode, type NodeKind } from './lib/build'
import { GRAPH_REPORT_LIMIT, useGraphData, type Graph } from './lib/useGraphData'

/** 左上角筛选面板占掉的宽度：适应画面时让开。 */
const FILTERS_INSET = 260
/** 没开详情时右侧只留一点边距。 */
const EDGE_INSET = 20
const NO_NODES: readonly GraphNode[] = []
const KINDS: readonly NodeKind[] = ['research', 'mine', 'web']
const ALL_SHOWN: Record<NodeKind, boolean> = { research: true, mine: true, web: true }

export default function GraphPage() {
  // useSearchParams 要求在 Suspense 边界内，否则整条路由无法静态预渲染。
  return (
    <Suspense fallback={null}>
      <GraphScreen />
    </Suspense>
  )
}

function GraphScreen() {
  const t = useTranslations('graph.page')
  const initialSpace = useSearchParams().get('space') ?? ''
  const load = useGraphData()
  const [query, setQuery] = useState('')
  const viewRef = useRef<GraphViewHandle>(null)
  const nodes = load.graph?.data.nodes ?? NO_NODES
  const board = useBoard(nodes, initialSpace)
  // 部分或全部取失败时先停在失败卡片上，用户选了「先看已取到的」才画。
  const blocked = load.failure !== null && !load.partialAccepted
  const graph = blocked ? null : load.graph
  const drawable = graph !== null && (graph.reportCount > 0 || graph.data.nodes.length > 0)

  // 选中并移到画面中央：搜索命中、详情里点邻居共用。
  const focusNode = (id: string) => {
    board.setSelectedId(id)
    viewRef.current?.centerOn(id)
  }

  // 输入即定位：跳到第一个名字匹配且可见的节点；清空不动。
  const locate = (value: string) => {
    setQuery(value)
    const hit = findNode(nodes, board.visible, value)
    if (hit) focusNode(hit.id)
  }
  const missed = query.trim() && !findNode(nodes, board.visible, query) ? query.trim() : null
  // 图画不出来时搜索框会卸载、回来时是空的；这两个出口把关键词一并清掉。
  const retry = () => {
    setQuery('')
    load.retry()
  }
  const showPartial = () => {
    setQuery('')
    load.acceptPartial()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <Toolbar title={t('title')} search={drawable} searchPlaceholder={t('searchPlaceholder')} onSearch={locate} />
      {drawable && graph.reportCount > 0 ? <ScopeNote failed={load.failure?.failed ?? 0} onRetry={retry} /> : null}
      {drawable ? (
        <Canvas graph={graph} board={board} viewRef={viewRef} onFocusNode={focusNode} missed={missed} />
      ) : (
        <Standby load={load} blocked={blocked} onRetry={retry} onShowPartial={showPartial} />
      )}
    </div>
  )
}

/** 图画出来之前（或画不出来时）的画布：失败、加载中、什么都没有。 */
function Standby({
  load,
  blocked,
  onRetry,
  onShowPartial,
}: {
  load: ReturnType<typeof useGraphData>
  blocked: boolean
  onRetry: () => void
  onShowPartial: () => void
}) {
  if (blocked && load.failure) {
    return (
      <GraphStage>
        <GhostGraph seed={31} />
        <GraphFailureCard failure={load.failure} onRetry={onRetry} onShowPartial={onShowPartial} />
      </GraphStage>
    )
  }
  const empty = load.graph !== null
  return (
    <GraphStage>
      <GhostGraph seed={empty ? 7 : 23} count={34} />
      {empty ? <GraphEmptyCard /> : <GraphProgressCard progress={load.progress} />}
    </GraphStage>
  )
}

/** 图上的范围说明；看的是不完整的图时写明缺了几次，并给重试。 */
function ScopeNote({ failed, onRetry }: { failed: number; onRetry: () => void }) {
  const t = useTranslations('graph.scope')
  return (
    <p className="m-0 px-6 pb-2 text-[12px] text-body-tertiary">
      {t('note', { limit: GRAPH_REPORT_LIMIT })}
      {failed > 0 ? (
        <>
          {t('failed', { count: failed })}
          <button type="button" onClick={onRetry} className="ml-1 bg-transparent p-0 text-evidence-text">
            {t('retry')}
          </button>
        </>
      ) : null}
    </p>
  )
}

/** 画布区：图 + 左上角筛选 + 右侧详情，叠加各种提示。 */
function Canvas({
  graph,
  board,
  viewRef,
  onFocusNode,
  missed,
}: {
  graph: Graph
  board: Board
  viewRef: Ref<GraphViewHandle>
  onFocusNode: (id: string) => void
  /** 搜了但没找到的关键词。 */
  missed: string | null
}) {
  const { user } = useUser()
  const { spaces } = useSpaces(user?.id)
  const space = spaces.find((s) => s.id === board.spaceId)
  const selected = graph.data.nodes.find((n) => n.id === board.activeId)
  const emptySpace = space && space.reportIds.length === 0 && space.sourceIds.length === 0 ? space : null

  return (
    <GraphStage>
      {/* 空间是空的时只藏起来、不卸载：节点位置、拖动和缩放要留着。 */}
      <div className={emptySpace ? 'invisible h-full' : 'h-full'}>
        <GraphView
          ref={viewRef}
          data={graph.data}
          neighbors={graph.neighbors}
          visible={board.visible}
          emphasis={space ? emphasisOf(space, graph.neighbors) : null}
          selectedId={board.activeId}
          onSelect={board.setSelectedId}
          linkDistance={board.linkDistance}
          leftInset={FILTERS_INSET}
          rightInset={selected ? DETAIL_INSET : EDGE_INSET}
        />
      </div>
      {emptySpace ? <EmptySpace space={emptySpace} /> : null}
      <Notices graph={graph} board={board} missed={emptySpace ? null : missed} covered={emptySpace !== null} />
      <GraphFilters
        counts={countsOf(graph.data.nodes)}
        shown={board.shown}
        onToggleKind={board.toggleKind}
        spaces={spaces}
        spaceId={space?.id ?? ''}
        onSpaceChange={board.setSpaceId}
        showIdle={board.showIdle}
        onToggleIdle={board.toggleIdle}
        linkDistance={board.linkDistance}
        onLinkDistanceChange={board.setLinkDistance}
      />
      <AnimatePresence>
        {selected && !emptySpace ? (
          <GraphDetail
            key="detail"
            node={selected}
            data={graph.data}
            visible={board.visible}
            onSelect={onFocusNode}
            onClose={() => board.setSelectedId(null)}
          />
        ) : null}
      </AnimatePresence>
    </GraphStage>
  )
}

/** 选中的空间里什么都没有：示意底图 + 去空间里放东西。 */
function EmptySpace({ space }: { space: Space }) {
  const t = useTranslations('graph.emptySpace')
  return (
    <>
      <GhostGraph seed={11} count={28} />
      <GraphMessage title={t('title', { name: space.name })} text={t('text')}>
        <Link href={`/spaces/${space.id}` as Route} className={PILL_GHOST}>
          {t('open')}
        </Link>
      </GraphMessage>
    </>
  )
}

/** 叠在图上的提示：资料还没被用到、筛选后什么都不剩、搜索没找到。 */
function Notices({
  graph,
  board,
  missed,
  covered,
}: {
  graph: Graph
  board: Board
  missed: string | null
  /** 画布已经被「空间是空的」盖住，其他提示不再叠。 */
  covered: boolean
}) {
  const t = useTranslations('graph.notices')
  const tGraph = useTranslations('graph')
  if (covered) return null
  if (graph.data.nodes.length > 0 && board.visible.size === 0) {
    return (
      <GraphMessage title={t('nothingVisible')} text={hiddenText(graph.data.nodes, board, tGraph)}>
        <button type="button" onClick={board.showAll} className={PILL_GHOST}>
          {t('showAll')}
        </button>
      </GraphMessage>
    )
  }
  return (
    <>
      {graph.reportCount === 0 ? <IdleBanner count={graph.data.nodes.length} /> : null}
      {missed ? (
        <div className="pointer-events-none absolute top-[90px] left-1/2 -translate-x-1/2 rounded-card bg-glass px-5 py-3.5 shadow-popover backdrop-blur-[30px]">
          <NoHit title={t('noHitTitle', { query: missed })} hint={t('noHitHint')} />
        </div>
      ) : null}
    </>
  )
}

type Board = ReturnType<typeof useBoard>

/** 筛选与选中状态。可见集合直接由它们算出来；选中的节点被筛掉时视为没选中。 */
function useBoard(nodes: readonly GraphNode[], urlSpace: string) {
  const { user } = useUser()
  const { spaces } = useSpaces(user?.id)
  const { prefs, update } = useBoardPrefs(user?.id)
  const { shown, showIdle, linkDistance } = prefs
  // 空间优先级：本次手动选的 > URL 的 `?space=` > 本地记忆；对不上现有空间（已删除）就当「全部空间」。
  const [chosenSpace, setChosenSpace] = useState<string | null>(null)
  const wantedSpace = chosenSpace ?? (urlSpace || prefs.spaceId)
  const spaceId = spaces.some((s) => s.id === wantedSpace) ? wantedSpace : ''
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const visible = visibleOf(nodes, shown, showIdle)
  const activeId = selectedId !== null && visible.has(selectedId) ? selectedId : null

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return {
    shown,
    toggleKind: (kind: NodeKind) => update((p) => ({ ...p, shown: { ...p.shown, [kind]: !p.shown[kind] } })),
    showIdle,
    toggleIdle: () => update((p) => ({ ...p, showIdle: !p.showIdle })),
    showAll: () => update((p) => ({ ...p, shown: ALL_SHOWN, showIdle: true })),
    linkDistance,
    setLinkDistance: (value: number) => update((p) => ({ ...p, linkDistance: value })),
    spaceId,
    setSpaceId: (id: string) => {
      setChosenSpace(id)
      update((p) => ({ ...p, spaceId: id }))
    },
    activeId,
    setSelectedId,
    visible,
  }
}

function visibleOf(
  nodes: readonly GraphNode[],
  shown: Record<NodeKind, boolean>,
  showIdle: boolean,
): Set<string> {
  return new Set(
    nodes.flatMap((n) => {
      const idle = n.kind !== 'research' && n.weight === 0
      return shown[n.kind] && (showIdle || !idle) ? [n.id] : []
    }),
  )
}

/**
 * 选了研究空间时点亮哪些节点：空间里的研究、这些研究引用到的资料、手动加进空间的资料。
 * 引用到的资料必须算上——连线两端都亮才亮，只放研究的话引用关系整个看不见。
 */
function emphasisOf(space: Space, neighbors: Graph['neighbors']): Set<string> {
  const reports = space.reportIds.map(researchKey)
  const cited = reports.flatMap((id) => [...(neighbors.get(id) ?? [])])
  return new Set([...reports, ...cited, ...space.sourceIds.map(sourceKey)])
}

function countsOf(nodes: readonly GraphNode[]): Record<NodeKind, number> {
  const count = (kind: NodeKind) => nodes.filter((n) => n.kind === kind).length
  return { research: count('research'), mine: count('mine'), web: count('web') }
}

function findNode(nodes: readonly GraphNode[], visible: ReadonlySet<string>, query: string): GraphNode | undefined {
  const q = query.trim().toLowerCase()
  if (!q) return undefined
  return nodes.find((n) => visible.has(n.id) && n.label.toLowerCase().includes(q))
}

/** 「研究、你的资料被隐藏了。」——说清楚是哪些开关让画布空了。 */
function hiddenText(nodes: readonly GraphNode[], board: Board, t: ReturnType<typeof useTranslations<'graph'>>): string {
  const counts = countsOf(nodes)
  const names = KINDS.flatMap((kind) => (!board.shown[kind] && counts[kind] > 0 ? [t(KIND_LABEL_KEY[kind])] : []))
  const idle = board.showIdle ? [] : [t('notices.idleNodes')]
  const list = [...names, ...idle].join(t('notices.listSeparator'))
  return t(names.length === KINDS.length ? 'notices.hiddenAll' : 'notices.hidden', { names: list })
}
