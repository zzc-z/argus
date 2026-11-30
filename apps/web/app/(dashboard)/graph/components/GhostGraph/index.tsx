/**
 * 铺满画布的灰色示意关系图：固定种子的随机点 + 就近连线。纯装饰，读屏跳过。
 *
 * 生成方法照设计稿 `docs/design/proposals/empty-states.html` 里的脚本。
 */

const WIDTH = 1000
const HEIGHT = 620
const LINK_DISTANCE = 170
const LINKS_PER_DOT = 2

interface Dot {
  id: number
  x: number
  y: number
  r: number
}

export function GhostGraph({ seed, count = 30 }: { seed: number; count?: number }) {
  const dots = dotsOf(seed, count)
  const links = dots.flatMap((from) =>
    dots
      .filter((to) => to.id > from.id && Math.hypot(from.x - to.x, from.y - to.y) < LINK_DISTANCE)
      .slice(0, LINKS_PER_DOT)
      .map((to) => ({ id: `${from.id}-${to.id}`, from, to })),
  )

  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 h-full w-full"
    >
      {links.map((l) => (
        <line key={l.id} x1={l.from.x} y1={l.from.y} x2={l.to.x} y2={l.to.y} className="stroke-divider stroke-[1.2]" />
      ))}
      {dots.map((d) => (
        <circle key={d.id} cx={d.x} cy={d.y} r={d.r} className="fill-muted stroke-panel stroke-2" />
      ))}
    </svg>
  )
}

/** 线性同余伪随机：同一个种子每次画出一样的图，服务端与客户端渲染一致。 */
function dotsOf(seed: number, count: number): Dot[] {
  let state = seed
  const next = () => {
    state = (state * 9301 + 49_297) % 233_280
    return state / 233_280
  }
  return Array.from({ length: count }, (_, id) => ({
    id,
    x: 60 + next() * 880,
    y: 40 + next() * 540,
    r: 4 + next() * 7,
  }))
}
