import type { Route } from 'next'
import Link from 'next/link'

import { PILL_GHOST, PILL_PRIMARY } from '@/components/shell/styles'

import { KIND_DOT, KIND_LABEL, type NodeKind } from '../../lib/build'

/**
 * 图谱空状态（没有研究、也没有可画的资料）：画布中间的玻璃卡。
 *
 * 设计稿：`docs/design/proposals/empty-states.html` 的「知识图谱：还没有研究」。
 */
const KINDS: readonly NodeKind[] = ['research', 'mine', 'web']

export function GraphEmptyCard() {
  return (
    <section
      aria-labelledby="graph-empty-title"
      className="group absolute top-1/2 left-1/2 w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-glass px-7 pt-[26px] pb-6 text-center shadow-popover backdrop-blur-[30px]"
    >
      <MiniGraph />
      <h1 id="graph-empty-title" className="mt-3.5 mb-0 text-[17px] font-semibold text-title">
        做完第一次研究，这里就会长出关系图
      </h1>
      <p className="mt-1.5 mb-0 text-[13px] leading-[21px] text-body-secondary">
        每次研究和它引用的资料会连成一张网：哪些资料最常被用到、哪些从没被用过，一眼就能看出来。
      </p>
      <ul className="mt-3.5 mb-0 flex list-none justify-center gap-3.5 p-0 text-[12px] text-body-secondary">
        {KINDS.map((kind) => (
          <li key={kind} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={`h-[9px] w-[9px] rounded-full ${KIND_DOT[kind]}`} />
            {KIND_LABEL[kind]}
          </li>
        ))}
      </ul>
      <div className="mt-5 flex justify-center gap-2">
        <Link href={'/explore' as Route} className={PILL_PRIMARY}>
          开始一次研究
        </Link>
        <Link href={'/library' as Route} className={PILL_GHOST}>
          去资料库上传
        </Link>
      </div>
    </section>
  )
}

function MiniGraph() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 96 56"
      className="mx-auto block h-14 w-24 transition-transform duration-[450ms] ease-[cubic-bezier(.34,1.56,.64,1)] motion-safe:group-hover:scale-110 motion-reduce:transition-none"
    >
      <path d="M24 28 58 12M24 28 62 44M58 12 84 26" className="fill-none stroke-graph-link stroke-[1.5]" />
      <circle cx="24" cy="28" r="9" className="fill-graph-research" />
      <circle cx="58" cy="12" r="6" className="fill-graph-mine" />
      <circle cx="62" cy="44" r="6" className="fill-graph-web" />
      <circle cx="84" cy="26" r="5" className="fill-graph-mine" />
    </svg>
  )
}
