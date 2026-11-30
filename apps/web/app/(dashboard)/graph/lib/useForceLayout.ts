'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'

import type { GraphLink, GraphNode } from './build'

/**
 * 力导布局：节点互相排斥、连线像弹簧、整体向中心收拢，逐帧迭代到稳定。
 *
 * 手写而不引 d3-force：几十到几百个节点，O(n²) 斥力足够快，省一个依赖。
 *
 * **模拟状态放在 ref 里原地改**：物理模拟每帧要改所有节点的速度和坐标，这是全项目
 * 「不可变」约定的有意例外，范围只限这个 hook 内部。每帧结束时把坐标拷一份成新的
 * Map 放进 state 交给渲染——外面拿到的永远是新引用、只读。
 */

export interface Point {
  x: number
  y: number
  vx: number
  vy: number
  /** 拖动中钉住的位置；null = 自由。 */
  fx: number | null
  fy: number | null
}

const REPULSION = 1400
const SPRING = 0.06
const GRAVITY = 0.004
const DAMPING = 0.82
const COOLING = 0.985
const MIN_ALPHA = 0.005
/** 开了「减少动态效果」时一次算到稳定再画，不播放散开的过程。 */
const SETTLE_TICKS = 400

export interface ForceLayout {
  /** 本帧各节点的坐标。 */
  positions: ReadonlyMap<string, { x: number; y: number }>
  /** 布局第一次基本稳定（可以「适应画面」了）。 */
  settled: boolean
  reheat: (alpha?: number) => void
  pin: (id: string, x: number, y: number) => void
  release: (id: string) => void
}

export function useForceLayout(
  nodes: readonly GraphNode[],
  links: readonly GraphLink[],
  visible: ReadonlySet<string>,
  linkDistance: number,
): ForceLayout {
  const posRef = useRef(new Map<string, Point>())
  const alphaRef = useRef(1)
  const rafRef = useRef<number | null>(null)
  const [positions, setPositions] = useState<ReadonlyMap<string, { x: number; y: number }>>(new Map())
  const [settled, setSettled] = useState(false)
  // tick 在 rAF 回调里读最新的输入，不随每次渲染重建循环。
  const inputRef = useRef({ nodes, links, visible, linkDistance })

  const tick = () => {
    const { nodes: ns, links: ls, visible: vis, linkDistance: dist } = inputRef.current
    const pos = posRef.current
    const alpha = alphaRef.current
    const live = ns.flatMap((n) => {
      const p = pos.get(n.id)
      return p && vis.has(n.id) ? [p] : []
    })
    for (let i = 0; i < live.length; i += 1) {
      for (let j = i + 1; j < live.length; j += 1) {
        const a = live[i]
        const b = live[j]
        if (!a || !b) continue
        const dx = b.x - a.x
        const dy = b.y - a.y
        const d2 = dx * dx + dy * dy || 0.01
        const d = Math.sqrt(d2)
        const f = (REPULSION / d2) * alpha
        a.vx -= (dx / d) * f
        a.vy -= (dy / d) * f
        b.vx += (dx / d) * f
        b.vy += (dy / d) * f
      }
    }
    for (const l of ls) {
      const s = pos.get(l.source)
      const t = pos.get(l.target)
      if (!s || !t || !vis.has(l.source) || !vis.has(l.target)) continue
      const dx = t.x - s.x
      const dy = t.y - s.y
      const d = Math.hypot(dx, dy) || 0.01
      // 引用越多拉得越近
      const target = dist * Math.max(0.6, 1.15 - l.weight * 0.08)
      const f = ((d - target) / d) * SPRING * alpha
      s.vx += dx * f
      s.vy += dy * f
      t.vx -= dx * f
      t.vy -= dy * f
    }
    for (const p of live) {
      if (p.fx !== null && p.fy !== null) {
        p.x = p.fx
        p.y = p.fy
        p.vx = 0
        p.vy = 0
        continue
      }
      p.vx = (p.vx - p.x * GRAVITY * alpha) * DAMPING
      p.vy = (p.vy - p.y * GRAVITY * alpha) * DAMPING
      p.x += p.vx
      p.y += p.vy
    }
    alphaRef.current = alpha * COOLING
  }

  const publish = () => {
    setPositions(new Map([...posRef.current].map(([id, p]) => [id, { x: p.x, y: p.y }])))
  }

  const run = () => {
    if (rafRef.current !== null) return
    const step = () => {
      if (alphaRef.current < MIN_ALPHA) {
        rafRef.current = null
        setSettled(true)
        publish()
        return
      }
      tick()
      if (alphaRef.current < 0.08) setSettled(true)
      publish()
      rafRef.current = requestAnimationFrame(step)
    }
    rafRef.current = requestAnimationFrame(step)
  }

  const reheat = (alpha = 0.6) => {
    alphaRef.current = Math.max(alphaRef.current, alpha)
    run()
  }

  // 同步最新输入；显隐集合或连线长度变了就升温，让布局跟上。
  // 显隐按内容比较：父组件每次渲染都会算出新的 Set，按引用比会一直升温。
  useEffect(() => {
    const prev = inputRef.current
    inputRef.current = { nodes, links, visible, linkDistance }
    if (prev.linkDistance !== linkDistance || !sameSet(prev.visible, visible)) reheat(0.5)
  })

  // 重新升温并开跑。读的都是 ref，包成 effect event：只在节点集合变化时重新布局。
  const restart = useEffectEvent(() => {
    alphaRef.current = 1
    // 减少动态效果：先在这里算到稳定，run 的第一帧就会停下并画出结果。
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (let i = 0; i < SETTLE_TICKS; i += 1) tick()
    }
    run()
  })

  // 新出现的节点放到初始位置（按种类分三个方向散开，开局不是一团）；数据变了重新升温。
  useEffect(() => {
    const pos = posRef.current
    const angle = { research: 0, mine: 2.1, web: 4.2 }
    for (const [i, n] of nodes.entries()) {
      if (pos.has(n.id)) continue
      const a = angle[n.kind] + (i % 7) * 0.25
      const r = 120 + (i % 5) * 30
      pos.set(n.id, { x: Math.cos(a) * r, y: Math.sin(a) * r, vx: 0, vy: 0, fx: null, fy: null })
    }
    restart()
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [nodes])

  const pin = (id: string, x: number, y: number) => {
    const p = posRef.current.get(id)
    if (!p) return
    p.fx = x
    p.fy = y
    reheat(0.3)
  }

  const release = (id: string) => {
    const p = posRef.current.get(id)
    if (!p) return
    p.fx = null
    p.fy = null
  }

  return { positions, settled, reheat, pin, release }
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((v) => b.has(v))
}
