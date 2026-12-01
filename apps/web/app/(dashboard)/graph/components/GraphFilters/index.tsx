'use client'

import { useTranslations } from 'use-intl'

import { FOCUS_RING, HOVER_BG } from '@/components/shell/styles'
import type { Space } from '@/lib/research/spaces'

import { LINK_DISTANCE_MAX, LINK_DISTANCE_MIN } from '../../lib/boardPrefs'
import { KIND_DOT, KIND_LABEL_KEY, type NodeKind } from '../../lib/build'

/**
 * 图谱左上角的筛选面板：三类节点显隐、按研究空间高亮、闲置资料开关、连线长度。
 *
 * 设计稿：`docs/design/proposals/new-modules.html` 的 `.g-filters`。受控组件，状态在页面上。
 */
export interface GraphFiltersProps {
  counts: Record<NodeKind, number>
  shown: Record<NodeKind, boolean>
  onToggleKind: (kind: NodeKind) => void
  spaces: readonly Space[]
  spaceId: string
  onSpaceChange: (id: string) => void
  showIdle: boolean
  onToggleIdle: () => void
  linkDistance: number
  onLinkDistanceChange: (value: number) => void
}

const KINDS: readonly NodeKind[] = ['research', 'mine', 'web']
const HEADING = 'm-0 text-[12px] font-medium text-body-tertiary'

export function GraphFilters({
  counts,
  shown,
  onToggleKind,
  spaces,
  spaceId,
  onSpaceChange,
  showIdle,
  onToggleIdle,
  linkDistance,
  onLinkDistanceChange,
}: GraphFiltersProps) {
  const t = useTranslations('graph.filters')
  const tGraph = useTranslations('graph')
  return (
    <div className="absolute top-3 left-3 flex w-[236px] flex-col gap-2.5 rounded-card bg-glass p-3 shadow-glass backdrop-blur-[30px]">
      <h2 className={HEADING}>{t('show')}</h2>
      <ul className="m-0 list-none p-0">
        {KINDS.map((kind) => (
          <li key={kind}>
            <button
              type="button"
              aria-pressed={shown[kind]}
              onClick={() => onToggleKind(kind)}
              className={`group flex w-full items-center gap-2 rounded-lg bg-transparent px-1.5 py-[5px] text-left text-[13px] text-title aria-[pressed=false]:text-disabled ${HOVER_BG} ${FOCUS_RING}`}
            >
              <span
                aria-hidden="true"
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${shown[kind] ? KIND_DOT[kind] : 'shadow-[inset_0_0_0_1.5px_var(--border-strong)]'}`}
              />
              {tGraph(KIND_LABEL_KEY[kind])}
              <span className="ml-auto text-[12px] text-body-tertiary tabular-nums">{counts[kind]}</span>
            </button>
          </li>
        ))}
      </ul>

      {spaces.length > 0 ? (
        <label className="flex flex-col gap-1.5">
          <span className={HEADING}>{t('space')}</span>
          <select
            value={spaceId}
            onChange={(e) => onSpaceChange(e.target.value)}
            className={`h-[30px] w-full rounded-lg border-0 bg-surface px-2 text-[13px] text-title shadow-[0_0_0_0.5px_var(--ring),0_1px_2px_var(--ring)] ${FOCUS_RING}`}
          >
            <option value="">{t('allSpaces')}</option>
            {spaces.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <button
        type="button"
        aria-pressed={showIdle}
        onClick={onToggleIdle}
        className={`flex items-center justify-between rounded-lg bg-transparent px-1.5 py-1 text-[13px] text-title ${FOCUS_RING}`}
      >
        {t('showIdle')}
        <span
          aria-hidden="true"
          className={`flex h-4 w-7 shrink-0 items-center rounded-pill p-0.5 transition-colors ${showIdle ? 'bg-evidence' : 'bg-progress-pending'}`}
        >
          <span
            className={`h-3 w-3 rounded-full bg-surface shadow-[0_1px_2px_var(--ring)] transition-transform duration-200 motion-reduce:transition-none ${showIdle ? 'translate-x-3' : ''}`}
          />
        </span>
      </button>

      <label className="flex items-center gap-2 px-1.5 text-[12.5px] text-body-secondary">
        {t('linkDistance')}
        <input
          type="range"
          min={LINK_DISTANCE_MIN}
          max={LINK_DISTANCE_MAX}
          value={linkDistance}
          onChange={(e) => onLinkDistanceChange(Number(e.target.value))}
          className="min-w-0 flex-1 accent-[var(--green)]"
        />
      </label>
    </div>
  )
}
