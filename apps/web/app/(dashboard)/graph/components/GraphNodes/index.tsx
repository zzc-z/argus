import type { PointerEvent as ReactPointerEvent } from 'react'
import { useTranslations } from 'use-intl'

import { KIND_LABEL_KEY, radiusOf, type GraphNode, type NodeKind } from '../../lib/build'

/**
 * 图谱的节点层。节点可点、可拖、可键盘聚焦（回车 / 空格选中）。
 */
export interface GraphNodesProps {
  nodes: readonly GraphNode[]
  positions: ReadonlyMap<string, { x: number; y: number }>
  visible: ReadonlySet<string>
  selectedId: string | null
  /** 聚焦节点和它的邻居；null = 没有聚焦。 */
  focus: ReadonlySet<string> | null
  /** 空间筛选点亮的节点；null = 不筛。 */
  emphasis: ReadonlySet<string> | null
  /** 放大到一定倍数后资料名也常显。 */
  showAllLabels: boolean
  onHover: (id: string | null) => void
  onSelect: (id: string) => void
  onDragStart: (node: GraphNode, e: ReactPointerEvent<SVGGElement>) => void
}

const FILL: Record<NodeKind, string> = {
  research: 'fill-graph-research',
  mine: 'fill-graph-mine',
  web: 'fill-graph-web',
}
const LABEL_MAX = 16

export function GraphNodes({ nodes, positions, visible, focus, emphasis, showAllLabels, ...rest }: GraphNodesProps) {
  const isDim = (id: string) => (focus ? !focus.has(id) : emphasis !== null && !emphasis.has(id))

  return nodes.map((node) => {
    const point = positions.get(node.id)
    if (!point || !visible.has(node.id)) return null
    return (
      <NodeMark
        key={node.id}
        node={node}
        x={point.x}
        y={point.y}
        selected={node.id === rest.selectedId}
        dim={isDim(node.id)}
        showLabel={node.kind === 'research' || showAllLabels || (focus?.has(node.id) ?? false)}
        onHover={rest.onHover}
        onSelect={rest.onSelect}
        onDragStart={rest.onDragStart}
      />
    )
  })
}

interface NodeMarkProps extends Pick<GraphNodesProps, 'onHover' | 'onSelect' | 'onDragStart'> {
  node: GraphNode
  x: number
  y: number
  selected: boolean
  dim: boolean
  showLabel: boolean
}

function NodeMark({ node, x, y, selected, dim, showLabel, onHover, onSelect, onDragStart }: NodeMarkProps) {
  const t = useTranslations('graph')
  return (
    <g
      transform={`translate(${x},${y})`}
      tabIndex={0}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- SVG 里不能放 <button>，节点用 role=button + 键盘处理
      role="button"
      aria-label={t('nodes.label', { kind: t(KIND_LABEL_KEY[node.kind]), label: node.label })}
      aria-pressed={selected}
      onPointerDown={(e) => onDragStart(node, e)}
      onPointerEnter={() => onHover(node.id)}
      onPointerLeave={() => onHover(null)}
      onFocus={() => onHover(node.id)}
      onBlur={() => onHover(null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect(node.id)
        }
      }}
      className={`cursor-pointer outline-none transition-opacity duration-200 ${dim ? 'opacity-15' : ''}`}
    >
      <NodeShape node={node} selected={selected} showLabel={showLabel} />
    </g>
  )
}

function NodeShape({ node, selected, showLabel }: { node: GraphNode; selected: boolean; showLabel: boolean }) {
  const r = radiusOf(node)
  return (
    <>
      <circle r={r} className={`${FILL[node.kind]} ${selected ? 'stroke-title stroke-[2.5]' : 'stroke-panel stroke-2'}`} />
      {showLabel ? (
        <text
          x={r + 5}
          y={4}
          className={`pointer-events-none [paint-order:stroke] stroke-panel stroke-[3px] [stroke-linejoin:round] ${
            node.kind === 'research' ? 'fill-title text-[12px] font-semibold' : 'fill-body text-[11.5px]'
          }`}
        >
          {node.label.length > LABEL_MAX ? `${node.label.slice(0, LABEL_MAX)}…` : node.label}
        </text>
      ) : null}
    </>
  )
}
