'use client'

import { Plus } from 'lucide-react'
import { m } from 'motion/react'

import { PILL_PRIMARY } from '@/components/shell/styles'
import { enterVariants, staggerContainer } from '@/lib/motion'

/**
 * 研究空间的空状态：一个空间都没有时。
 *
 * 设计稿：`docs/design/proposals/empty-states.html` 的「研究空间：还没有空间」。
 * 插画是三张叠放的空间卡 + 加号，悬停时两侧散开、加号转 90°（系统开了「减少动态效果」时不动）。
 */
export interface SpacesEmptyProps {
  onCreate: () => void
}

const STEPS = [
  { number: 1, title: '放进资料', text: '从资料库挑出这个课题相关的几份' },
  { number: 2, title: '写下研究要求', text: '比如结论先行、数据注明来源' },
  { number: 3, title: '在空间里提问', text: '新研究会自动归进这个空间' },
]

const SPRING =
  'transition-transform duration-[450ms] ease-[cubic-bezier(.34,1.56,.64,1)] motion-reduce:transition-none'
const SHEET = `absolute top-2.5 left-[34px] h-[82px] w-[100px] rounded-[12px] bg-surface p-2.5 shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-hover)] ${SPRING}`

export function SpacesEmpty({ onCreate }: SpacesEmptyProps) {
  return (
    <m.section
      aria-labelledby="spaces-empty-title"
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      className="group mt-14 flex flex-col items-center text-center"
    >
      <m.div variants={enterVariants}>
        <SpacesArt />
      </m.div>
      <m.h1
        id="spaces-empty-title"
        variants={enterVariants}
        className="mt-[22px] mb-0 text-[19px] leading-7 font-semibold tracking-[-0.01em] text-title"
      >
        把一个课题收进一个空间
      </m.h1>
      <m.p variants={enterVariants} className="mt-1.5 mb-0 max-w-[440px] text-[13.5px] leading-[22px] text-body-secondary">
        同一个课题的研究、相关资料和研究要求放在一起，以后接着追问不用从头找。
      </m.p>
      <m.div variants={enterVariants} className="mt-5">
        <button type="button" onClick={onCreate} className={PILL_PRIMARY}>
          <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
          新建空间
        </button>
      </m.div>
      <m.ol variants={enterVariants} className="mt-7 mb-0 grid w-full max-w-[560px] list-none grid-cols-3 gap-2.5 p-0">
        {STEPS.map((step) => (
          <li key={step.number} className="rounded-[12px] bg-surface px-3.5 py-3 text-left shadow-[0_0_0_0.5px_var(--ring)]">
            <span className="flex items-center gap-[7px] text-[13px] font-semibold text-title">
              <span className="grid h-[18px] w-[18px] place-items-center rounded-full bg-evidence-tint text-[12px] text-evidence-text">
                {step.number}
              </span>
              {step.title}
            </span>
            <span className="mt-1 block text-[12px] leading-[18px] text-body-tertiary">{step.text}</span>
          </li>
        ))}
      </m.ol>
      <m.p variants={enterVariants} className="mt-[18px] mb-0 text-[12px] text-body-tertiary">
        空间先保存在这台设备的浏览器里，同步到账户即将支持
      </m.p>
    </m.section>
  )
}

function SpacesArt() {
  return (
    <div aria-hidden="true" className="relative h-28 w-[168px]">
      <Sheet
        tint="bg-[color-mix(in_srgb,var(--graph-mine)_14%,transparent)]"
        className="[transform:rotate(-9deg)_translate(-14px,6px)] motion-safe:group-hover:[transform:rotate(-14deg)_translate(-26px,4px)]"
      />
      <Sheet
        tint="bg-[color-mix(in_srgb,var(--graph-web)_16%,transparent)]"
        className="[transform:rotate(9deg)_translate(14px,6px)] motion-safe:group-hover:[transform:rotate(14deg)_translate(26px,4px)]"
      />
      <Sheet tint="bg-evidence-tint" className="z-[2] motion-safe:group-hover:[transform:translateY(-4px)]" />
      <span
        className={`absolute right-[18px] bottom-1.5 z-[3] grid h-[30px] w-[30px] place-items-center rounded-full bg-btn-primary text-btn-primary-text shadow-[0_0_0_3px_var(--bg-panel),var(--shadow-stack-hover)] motion-safe:group-hover:[transform:rotate(90deg)_scale(1.06)] ${SPRING}`}
      >
        <Plus size={14} strokeWidth={2.4} />
      </span>
    </div>
  )
}

function Sheet({ tint, className }: { tint: string; className: string }) {
  return (
    <span className={`${SHEET} ${className}`}>
      <span className={`mb-[9px] block h-[22px] w-[22px] rounded-[7px] ${tint}`} />
      <span className="mt-[5px] block h-1.5 w-[70%] rounded-[3px] bg-muted" />
      <span className="mt-[5px] block h-1.5 rounded-[3px] bg-subtle" />
    </span>
  )
}
