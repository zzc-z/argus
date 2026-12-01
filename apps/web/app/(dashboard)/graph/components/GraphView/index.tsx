'use client'

import { useImperativeHandle, useRef, useState, type PointerEvent as ReactPointerEvent, type Ref } from 'react'
import { useTranslations } from 'use-intl'

import type { GraphData, GraphNode } from '../../lib/build'
import { trackPointer } from '../../lib/pointer'
import { useForceLayout, type ForceLayout } from '../../lib/useForceLayout'
import { useViewport } from '../../lib/useViewport'
import { GraphLinks } from '../GraphLinks'
import { GraphNodes } from '../GraphNodes'
import { ZoomControls } from '../ZoomControls'

/**
 * 知识图谱的画布：SVG 节点与连线 + 平移 / 缩放 / 拖节点 / 悬停高亮。
 *
 * 交互照设计稿（`docs/design/proposals/new-modules.html`）：
 * - 拖节点调整位置；拖空白处平移；滚轮以指针为中心缩放；左下角放大 / 缩小 / 适应画面
 * - 悬停或键盘聚焦节点：它和直接相连的节点亮起，其余变淡，连线变绿
 * - 缩小时只显示研究的名字，放大或聚焦时才显示资料名（避免满屏文字）
 */

/** 放大到这个倍数以上时资料名也常显。 */
const LABEL_ZOOM = 1.15

export interface GraphViewProps {
  data: GraphData
  neighbors: ReadonlyMap<string, ReadonlySet<string>>
  visible: ReadonlySet<string>
  /** 空间筛选：不在其中的节点变淡；null = 不筛。 */
  emphasis: ReadonlySet<string> | null
  selectedId: string | null
  onSelect: (id: string | null) => void
  linkDistance: number
  /** 命令式控制：把节点移到画面中央（搜索、详情里点邻居）、适应画面。 */
  ref?: Ref<GraphViewHandle>
  /** 详情面板占掉的右侧宽度：适应画面时让开。 */
  rightInset: number
  /** 左上角筛选面板占掉的宽度。 */
  leftInset: number
}

export interface GraphViewHandle {
  centerOn: (id: string) => void
  fit: () => void
}

export function GraphView({ data, visible, emphasis, selectedId, onSelect, ref, ...rest }: GraphViewProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const t = useTranslations('graph.view')
  const [hoverId, setHoverId] = useState<string | null>(null)
  const layout = useForceLayout(data.nodes, data.links, visible, rest.linkDistance)
  const { view, panning, startPan, fit, centerOn, zoomBy, toWorld } = useViewport({
    svgRef,
    positions: layout.positions,
    visible,
    settled: layout.settled,
    leftInset: rest.leftInset,
    rightInset: rest.rightInset,
  })
  useImperativeHandle(ref, () => ({ centerOn, fit }))
  const focusId = hoverId ?? selectedId
  const focus = focusId ? new Set([focusId, ...(rest.neighbors.get(focusId) ?? [])]) : null
  const shared = { positions: layout.positions, visible, emphasis }

  return (
    <div className="relative h-full w-full">
      <svg
        ref={svgRef}
        onPointerDown={(e) => startPan(e, () => onSelect(null))}
        className={`block h-full w-full touch-none ${panning ? 'cursor-grabbing' : 'cursor-grab'}`}
      >
        <title>{t('title')}</title>
        <rect className="graph-bg fill-transparent" width="100%" height="100%" />
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          <GraphLinks {...shared} links={data.links} focusId={focusId} />
          <GraphNodes
            {...shared}
            nodes={data.nodes}
            selectedId={selectedId}
            focus={focus}
            showAllLabels={view.k > LABEL_ZOOM}
            onHover={setHoverId}
            onSelect={onSelect}
            onDragStart={(node, e) => dragNode(e, node, { layout, toWorld, onSelect })}
          />
        </g>
      </svg>
      <ZoomControls onZoomIn={() => zoomBy(1.25)} onZoomOut={() => zoomBy(0.8)} onFit={fit} />
    </div>
  )
}

/** 拖节点：拖动中钉在指针位置，结束后放开；没拖动就松开算点选。 */
function dragNode(
  e: ReactPointerEvent<SVGGElement>,
  node: GraphNode,
  {
    layout,
    toWorld,
    onSelect,
  }: {
    layout: ForceLayout
    toWorld: (clientX: number, clientY: number) => { x: number; y: number }
    onSelect: (id: string) => void
  },
) {
  e.stopPropagation()
  trackPointer(e, {
    onMove: (_dx, _dy, event) => {
      const w = toWorld(event.clientX, event.clientY)
      layout.pin(node.id, w.x, w.y)
    },
    onEnd: (tapped) => {
      layout.release(node.id)
      if (tapped) onSelect(node.id)
    },
  })
}
