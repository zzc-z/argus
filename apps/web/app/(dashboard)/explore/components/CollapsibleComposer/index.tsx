'use client'

import { AnimatePresence, m } from 'motion/react'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { useTranslations } from 'use-intl'

import { SendIcon } from '../../icons'
import { PromptInput, type PromptInputProps } from '../PromptInput'

/**
 * 会随滚动收放的追问框（研究页与报告页共用）。
 *
 * 主流 AI 页面的追问框钉在底部（Perplexity 答案页），且不该挡住正文。这里在
 * 用户往上读时把它收成一行「继续追问…」胶囊；读到底、点胶囊或框里有字时
 * 展开成完整输入框。点开后再滚动一段（框是空的），自动收回。
 *
 * 研究进行中（`disabled`）不收：那时右下角是「停止」，收起就够不着了。
 */

/** 报告末尾离视口底部超过这个距离（px）算「在往上读」。 */
const AWAY_PX = 160

/** 点开后再滚动超过这个距离（px）就收回（框里没字时）。 */
const COLLAPSE_SCROLL_PX = 48

/**
 * 形变用带回弹的弹簧：尺寸变化时轻微过冲再回位，像果冻。
 * `visualDuration` 是肉眼感到「到位」的时长，回弹的尾巴不计在内。
 */
const JELLY = { type: 'spring', visualDuration: 0.38, bounce: 0.32 } as const

const FADE = {
  initial: { opacity: 0, scale: 0.96 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 0.96 },
  transition: { opacity: { duration: 0.16 }, scale: JELLY },
} as const

export interface CollapsibleComposerProps extends PromptInputProps {
  /** 输入框的 ref（必填：点胶囊展开后要把焦点送进去）。 */
  inputRef: RefObject<HTMLInputElement | null>
  /** 页面的滚动容器。 */
  scrollRef: RefObject<HTMLDivElement | null>
  /** 内容末尾的哨兵元素：它离开视口底部 = 用户在往上读。 */
  bottomRef: RefObject<HTMLDivElement | null>
}

export function CollapsibleComposer({
  scrollRef,
  bottomRef,
  ...inputProps
}: CollapsibleComposerProps) {
  const t = useTranslations('research.composer')
  const { value, disabled, inputRef } = inputProps
  const away = useAwayFromBottom(scrollRef, bottomRef)
  const [pinned, setPinned] = useState(false)
  // 点开那一刻的滚动位置：之后滚出 COLLAPSE_SCROLL_PX 就收回。
  const pinTopRef = useRef(0)

  // 收回后完整框被胶囊替换（卸载），焦点随之离开，不需要手动 blur。
  useCollapseOnScroll(scrollRef, pinned && value === '', pinTopRef, () => setPinned(false))

  const compact = away === true && !pinned && value === '' && !disabled

  const expand = () => {
    pinTopRef.current = scrollRef.current?.scrollTop ?? 0
    setPinned(true)
    // popLayout：完整框在同一次提交里挂载；preventScroll 防止聚焦时
    // 浏览器把它滚进视口——那一下滚动会立刻触发收回。
    setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 0)
  }

  return (
    // 吸底区域铺一层由透明渐到面板底色的背景：没有它，免责文案与输入框
    // 下方的空隙会直接叠在滚动的正文上，两行字压在一起看不清。
    <div className="bg-linear-to-b to-panel sticky bottom-0 mt-auto from-transparent to-40% px-12 pb-5 pt-6">
      {/* 首次测量前不知道该是完整框还是胶囊：先占位不显示。否则先渲染完整框、
          测量后再切成胶囊，会带着切换动画「闪一下」（进入长报告时必现）。
          测量完成时整棵 m.div 才首次挂载，AnimatePresence initial={false}，不播动画。 */}
      {away === null ? (
        <div aria-hidden="true" className="invisible mx-auto h-11 w-full max-w-[760px]" />
      ) : (
        <m.div
          layout
          transition={JELLY}
          className={compact ? 'mx-auto w-[300px]' : 'mx-auto w-full max-w-[760px]'}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            {compact ? (
              <m.button
                key="pill"
                type="button"
                {...FADE}
                onClick={expand}
                className="rounded-pill bg-glass text-body-secondary shadow-glass backdrop-saturate-170 flex h-11 w-full cursor-text items-center gap-3 pl-5 pr-1.5 text-left text-[14px] backdrop-blur-[30px]"
              >
                <span className="flex-1">{t('pill')}</span>
                <span className="bg-btn-primary text-btn-primary-text flex h-8 w-8 items-center justify-center rounded-full">
                  <SendIcon size={14} strokeWidth={2.3} />
                </span>
              </m.button>
            ) : (
              <m.div key="full" {...FADE}>
                <PromptInput {...inputProps} />
                <p className="text-body-tertiary mb-0 mt-2 text-center text-[12px]">
                  {t('disclaimer')}
                </p>
              </m.div>
            )}
          </AnimatePresence>
        </m.div>
      )}
    </div>
  )
}

/**
 * 报告末尾是否已经离开视口底部 `AWAY_PX` 以上。
 *
 * 观察末尾的哨兵元素：滚动、内容长高都会改变它与视口的相对位置，
 * IntersectionObserver 一并覆盖；首次 observe 也会回调，拿到初始状态。
 * 回调之前返回 `null`（还不知道），调用方据此先不渲染，避免猜错再切换。
 */
function useAwayFromBottom(
  scrollRef: RefObject<HTMLDivElement | null>,
  bottomRef: RefObject<HTMLDivElement | null>,
): boolean | null {
  const [away, setAway] = useState<boolean | null>(null)

  useEffect(() => {
    const sentinel = bottomRef.current
    const observer = new IntersectionObserver(
      ([entry]) => setAway(!(entry?.isIntersecting ?? true)),
      // 视口底边往下扩 AWAY_PX：哨兵在这段距离内都算「到底了」。
      { root: scrollRef.current, rootMargin: `0px 0px ${AWAY_PX}px 0px` },
    )
    if (sentinel) observer.observe(sentinel)
    return () => observer.disconnect()
  }, [scrollRef, bottomRef])

  return away
}

/** 点开后（`active`）滚出 `COLLAPSE_SCROLL_PX`，调一次 `onCollapse`。 */
function useCollapseOnScroll(
  scrollRef: RefObject<HTMLDivElement | null>,
  active: boolean,
  pinTopRef: RefObject<number>,
  onCollapse: () => void,
) {
  const onCollapseRef = useRef(onCollapse)

  useEffect(() => {
    onCollapseRef.current = onCollapse
  })

  useEffect(() => {
    const scroller = active ? scrollRef.current : null
    const onScroll = () => {
      if (!scroller) return
      if (Math.abs(scroller.scrollTop - pinTopRef.current) > COLLAPSE_SCROLL_PX) {
        onCollapseRef.current()
      }
    }
    // oxlint-disable-next-line github/prefer-observers -- 要知道「点开后又滚了多远」：IntersectionObserver 只在越过阈值时回调，阈值内的滚动感知不到
    scroller?.addEventListener('scroll', onScroll)
    return () => scroller?.removeEventListener('scroll', onScroll)
  }, [scrollRef, active, pinTopRef])
}
