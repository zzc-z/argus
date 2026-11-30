import type { GraphLink } from '../../lib/build'

/**
 * 图谱的连线层。聚焦节点时与它相连的线变绿、其余变淡；按空间筛选时两端都点亮的线才亮。
 */
export interface GraphLinksProps {
  links: readonly GraphLink[]
  positions: ReadonlyMap<string, { x: number; y: number }>
  visible: ReadonlySet<string>
  /** 悬停或选中的节点。 */
  focusId: string | null
  /** 空间筛选点亮的节点；null = 不筛。 */
  emphasis: ReadonlySet<string> | null
}

export function GraphLinks({ links, positions, visible, focusId, emphasis }: GraphLinksProps) {
  const isDim = (l: GraphLink, hot: boolean) => {
    if (focusId !== null) return !hot
    return emphasis !== null && !(emphasis.has(l.source) && emphasis.has(l.target))
  }

  return links.map((l) => {
    const s = positions.get(l.source)
    const t = positions.get(l.target)
    if (!s || !t || !visible.has(l.source) || !visible.has(l.target)) return null
    const hot = focusId !== null && (l.source === focusId || l.target === focusId)
    return (
      <line
        key={l.id}
        x1={s.x}
        y1={s.y}
        x2={t.x}
        y2={t.y}
        strokeWidth={0.8 + l.weight * 0.45}
        strokeLinecap="round"
        className={`transition-[stroke,stroke-opacity] duration-200 ${hot ? 'stroke-evidence' : 'stroke-graph-link'} ${isDim(l, hot) ? '[stroke-opacity:0.08]' : ''}`}
      />
    )
  })
}
