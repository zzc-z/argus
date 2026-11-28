'use client'

import { useEffect, useState } from 'react'

/**
 * 研究进行中的实时时钟。
 *
 * 进度卡步骤右侧的耗时（画板：`0:18`）是「基线 + 本段已过时间」，
 * 「本段已过时间」要靠现在的时刻减「本段开始的时刻」——没有这个时钟，
 * 正在跑的那一步右侧永远是空的，用户分不清「在跑但慢」与「卡死了」。
 *
 * ## 为什么单独一个 hook
 *
 * 它只有一件事（每秒跳一次），放在 page.tsx 里会让那个已经很长的文件
 * 再长一截；而且它的 effect 生命周期规则（必须有 cleanup）与页面其余
 * 逻辑无关，隔离出来好验证。
 *
 * ## 为什么不在停止时把 now 置 null
 *
 * 置 null 会让「这一秒的数字」变成上一个值——用户看到计时停住而不是
 * 归零。**显示什么由调用方决定**（`timeOf` 收到 null 就不显示耗时），
 * 这个 hook 只负责在跑的时候给出准确的当前时刻。
 */
export function useRunClock(running: boolean): number {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    // 定时器一直挂着，但**只在跑的时候才 setState**——空闲时每秒触发一次
    // 回调却不写 state，页面不会重渲染（React 对相同值会跳过）。
    const timer = setInterval(() => {
      if (running) setNow(Date.now())
    }, 1000)
    return () => clearInterval(timer)
  }, [running])

  return now
}
