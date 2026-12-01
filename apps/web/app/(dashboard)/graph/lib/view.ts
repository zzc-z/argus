/**
 * 画布视图（平移量与缩放倍数）的换算。纯函数。
 */

import { DETAIL_INSET } from './build'

export interface View {
  x: number
  y: number
  k: number
}

interface Position {
  x: number
  y: number
}

interface Size {
  width: number
  height: number
}

const MIN_K = 0.35
const MAX_K = 3
/** 适应画面最多放大到这个倍数。 */
const FIT_MAX_K = 1.6
/** 把节点移到中央时至少放大到这个倍数。 */
const CENTER_MIN_K = 1.2

/** 以 (px, py)（画布坐标）为中心缩放。 */
export function zoomed(v: View, factor: number, px: number, py: number): View {
  const k = Math.min(MAX_K, Math.max(MIN_K, v.k * factor))
  const wx = (px - v.x) / v.k
  const wy = (py - v.y) / v.k
  return { k, x: px - wx * k, y: py - wy * k }
}

/** 让这些点全部落进画布；左右两侧让开面板占掉的宽度。`points` 不能为空。 */
export function fittedView(points: readonly Position[], size: Size, leftInset: number, rightInset: number): View {
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const minX = Math.min(...xs) - 60
  // 右侧留给标签：最长 16 个汉字约 200
  const maxX = Math.max(...xs) + 220
  const minY = Math.min(...ys) - 50
  const maxY = Math.max(...ys) + 50
  const w = Math.max(200, size.width - leftInset - rightInset)
  const k = Math.min(FIT_MAX_K, w / (maxX - minX), size.height / (maxY - minY))
  return {
    k,
    x: leftInset + (w - (maxX - minX) * k) / 2 - minX * k,
    y: (size.height - (maxY - minY) * k) / 2 - minY * k,
  }
}

/** 把一个点移到画面中央。 */
export function centeredView(v: View, point: Position, size: Size): View {
  const k = Math.max(v.k, CENTER_MIN_K)
  // 居中总是伴随打开详情，而这一刻页面传来的右侧留白可能还是抽屉打开前的值，所以用固定宽度。
  return { k, x: (size.width - DETAIL_INSET) / 2 - point.x * k, y: size.height / 2 - point.y * k }
}
