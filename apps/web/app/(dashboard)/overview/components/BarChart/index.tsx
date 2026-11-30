'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'

import { axisTicks } from '../../lib/stats'

/**
 * 概览页的柱状图（单系列或堆叠）。手写 SVG，不引图表库——两张图、一种形态，用不着。
 *
 * 规格按 dataviz 规范：柱顶 4px 圆角、堆叠段之间留 2px 缝、网格线极淡、只有一根 y 轴
 * （两个系列同单位才堆叠，不做双轴）；悬停整列出浮层，其余柱子变淡。
 * 颜色由调用方传 Tailwind 的 `fill-*` 类，跟随主题 token。
 */

export interface BarSeries {
  name: string
  /** 柱子的填充类，如 `fill-evidence`。 */
  fillClass: string
  /** 图例 / 浮层色块的底色类，如 `bg-evidence`。 */
  swatchClass: string
}

export interface BarDatum {
  label: string
  /** 与 `series` 一一对应，自下而上堆叠。 */
  values: number[]
}

export interface BarChartProps {
  data: BarDatum[]
  series: BarSeries[]
  /** 浮层里的数值写法。 */
  format: (value: number) => string
  /** y 轴刻度的写法（通常更短）。 */
  axisFormat: (value: number) => string
  /** 读屏用的整体说明。 */
  label: string
}

const HEIGHT = 200
const PAD = { left: 38, right: 6, top: 8, bottom: 24 }
const SEGMENT_GAP = 2
/** 横轴日期至少隔这么宽才标一个，窄了就隔得更开，避免文字叠在一起。 */
const LABEL_SPACING = 64

export function BarChart({ data, series, format, axisFormat, label }: BarChartProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const width = useWidth(wrapRef)
  const [hover, setHover] = useState<number | null>(null)

  const totals = data.map((d) => d.values.reduce((a, b) => a + b, 0))
  const ticks = axisTicks(Math.max(0, ...totals))
  const max = ticks.at(-1) ?? 1
  const innerW = Math.max(0, width - PAD.left - PAD.right)
  const step = data.length ? innerW / data.length : 0
  const barW = Math.max(2, Math.min(28, step - 4))
  const labelEvery = Math.max(1, Math.ceil(LABEL_SPACING / Math.max(step, 1)))
  const y = (v: number) => PAD.top + (HEIGHT - PAD.top - PAD.bottom) * (1 - v / max)
  const hovered = hover === null ? null : data[hover]

  return (
    <div ref={wrapRef} className="relative" onPointerLeave={() => setHover(null)}>
      <svg width={width} height={HEIGHT} role="img" aria-label={label} className="block">
        {ticks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} className="stroke-divider" />
            <text x={PAD.left - 6} y={y(v) + 3.5} textAnchor="end" className="fill-body-tertiary text-[11px]">
              {axisFormat(v)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = PAD.left + i * step + (step - barW) / 2
          return (
            <g key={d.label} className={`transition-opacity duration-150 ${hover !== null && hover !== i ? 'opacity-40' : ''}`}>
              <Stack values={d.values} series={series} x={x} width={barW} y={y} />
              {i % labelEvery === 0 ? (
                <text x={x + barW / 2} y={HEIGHT - 6} textAnchor="middle" className="fill-body-tertiary text-[11px]">
                  {d.label}
                </text>
              ) : null}
              <rect
                x={PAD.left + i * step}
                y={PAD.top}
                width={step}
                height={HEIGHT - PAD.top - PAD.bottom}
                className="fill-transparent"
                onPointerEnter={() => setHover(i)}
              />
            </g>
          )
        })}
      </svg>

      {hovered && hover !== null ? (
        <output
          className="pointer-events-none absolute block top-2 z-10 min-w-[128px] rounded-[10px] bg-glass px-2.5 py-2 text-[12px] leading-[18px] shadow-popover backdrop-blur-[30px]"
          style={tooltipPosition(PAD.left + hover * step + step / 2, width)}
        >
          <div className="mb-0.5 text-[12.5px] font-semibold text-title">{hovered.label}</div>
          {series.map((s, si) => (
            <div key={s.name} className="flex items-center gap-1.5 text-body-secondary">
              <i className={`h-2 w-2 rounded-[2px] ${s.swatchClass}`} />
              {s.name}
              <span className="ml-auto pl-3 text-title tabular-nums">{format(hovered.values[si] ?? 0)}</span>
            </div>
          ))}
        </output>
      ) : null}
    </div>
  )
}

/** 一列柱子：自下而上堆叠，最上一段有圆角，段与段之间留缝。 */
function Stack({
  values,
  series,
  x,
  width,
  y,
}: {
  values: number[]
  series: BarSeries[]
  x: number
  width: number
  y: (v: number) => number
}) {
  const topIndex = values.findLastIndex((v) => v > 0)
  const bases = values.map((_, i) => values.slice(0, i).reduce((a, b) => a + b, 0))
  return (
    <>
      {series.map((s, i) => {
        const v = values[i] ?? 0
        if (v <= 0) return null
        const base = bases[i] ?? 0
        const gap = base > 0 ? SEGMENT_GAP : 0
        const bottom = y(base) - gap
        const top = y(base + v)
        const h = Math.max(0, bottom - top)
        const r = i === topIndex ? Math.min(4, width / 2, h) : 0
        return (
          <path
            key={s.name}
            className={s.fillClass}
            d={`M${x},${bottom} V${top + r} q0,-${r} ${r},-${r} H${x + width - r} q${r},0 ${r},${r} V${bottom} Z`}
          />
        )
      })}
    </>
  )
}

/** 浮层贴着悬停的那一列；靠右时翻到左边，不出卡片。 */
function tooltipPosition(cx: number, width: number): { left: number } | { right: number } {
  return cx > width - 160 ? { right: width - cx + 10 } : { left: cx + 10 }
}

/** 跟随容器宽度（卡片随窗口伸缩）。 */
function useWidth(ref: RefObject<HTMLDivElement | null>): number {
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0))
    if (ref.current) observer.observe(ref.current)
    return () => observer.disconnect()
  }, [ref])
  return width
}
