'use client'

/**
 * 画布的视图状态与操作：适应画面、居中、缩放、平移、滚轮。
 */

import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react'

import { trackPointer } from './pointer'
import { centeredView, fittedView, zoomed, type View } from './view'

type SvgRef = RefObject<SVGSVGElement | null>

export interface ViewportInput {
  svgRef: SvgRef
  positions: ReadonlyMap<string, { x: number; y: number }>
  visible: ReadonlySet<string>
  /** 布局第一次基本稳定。 */
  settled: boolean
  leftInset: number
  rightInset: number
}

export function useViewport({ svgRef, positions, visible, settled, leftInset, rightInset }: ViewportInput) {
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 })
  const userMovedRef = useRef(false)
  // 用户动过视图之后，布局稳定时就不再自动适应。
  const moveView = (next: (v: View) => View) => {
    userMovedRef.current = true
    setView(next)
  }
  const rectOf = () => svgRef.current?.getBoundingClientRect()

  const applyFit = () => {
    const rect = rectOf()
    const points = [...positions].flatMap(([id, p]) => (visible.has(id) ? [p] : []))
    if (rect && points.length > 0) setView(fittedView(points, rect, leftInset, rightInset))
  }
  // 自动适应（用户已经动过视图就不抢）。
  const autoFit = useEffectEvent(() => {
    if (!userMovedRef.current) applyFit()
  })
  // 布局散开的过程中视图跟着适应：否则初始视图是 (0,0)，节点先挤在画布左上角，
  // 等布局稳定（约 3 秒）才整体「跳」进画面，看起来像图加载了两次。
  useEffect(() => {
    if (!settled && positions.size > 0) autoFit()
  }, [positions, settled])
  // 布局第一次稳定时再适应一次，收个尾。
  useEffect(() => {
    if (settled) autoFit()
  }, [settled])

  useWheelZoom(svgRef, (factor, px, py) => moveView((v) => zoomed(v, factor, px, py)))
  const { panning, startPan } = usePan(view, moveView)

  const fit = () => {
    userMovedRef.current = false
    applyFit()
  }
  // 坐标取调用那一刻的（不追着每帧的坐标跑）。
  const centerOn = (id: string) => {
    const rect = rectOf()
    const p = positions.get(id)
    if (rect && p) moveView((v) => centeredView(v, p, rect))
  }
  const zoomBy = (factor: number) => {
    const rect = rectOf()
    if (rect) moveView((v) => zoomed(v, factor, rect.width / 2, rect.height / 2))
  }
  const toWorld = (clientX: number, clientY: number) => {
    const rect = rectOf()
    if (!rect) return { x: 0, y: 0 }
    return { x: (clientX - rect.left - view.x) / view.k, y: (clientY - rect.top - view.y) / view.k }
  }

  return { view, panning, startPan, fit, centerOn, zoomBy, toWorld }
}

/** 拖空白处平移；没拖动就松开算点了一下空白。 */
function usePan(view: View, moveView: (next: (v: View) => View) => void) {
  const [panning, setPanning] = useState(false)
  const startPan = (e: ReactPointerEvent<SVGSVGElement>, onTap: () => void) => {
    // 只在空白处起手：节点自己处理拖动。
    if (e.target !== e.currentTarget && !(e.target as Element).classList.contains('graph-bg')) return
    const origin = view
    const started = trackPointer(e, {
      onMove: (dx, dy) => moveView((v) => ({ ...v, x: origin.x + dx, y: origin.y + dy })),
      onEnd: (tapped) => {
        setPanning(false)
        if (tapped) onTap()
      },
    })
    if (started) setPanning(true)
  }
  return { panning, startPan }
}

/** 滚轮以指针为中心缩放。要 preventDefault（否则整页跟着滚），React 的 onWheel 是 passive 的，只能原生挂。 */
function useWheelZoom(svgRef: SvgRef, onZoom: (factor: number, px: number, py: number) => void) {
  const handle = useEffectEvent((e: WheelEvent, rect: DOMRect) => {
    onZoom(Math.exp(-e.deltaY * 0.0015), e.clientX - rect.left, e.clientY - rect.top)
  })
  useEffect(() => {
    const svg = svgRef.current
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      if (svg) handle(e, svg.getBoundingClientRect())
    }
    // oxlint-disable-next-line github/require-passive-events -- 要 preventDefault 拦住页面滚动，passive 监听器不能拦
    svg?.addEventListener('wheel', onWheel, { passive: false })
    return () => svg?.removeEventListener('wheel', onWheel)
  }, [svgRef])
}
