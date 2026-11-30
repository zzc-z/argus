/**
 * 侧边栏各处共用的交互态类名（导航、最近研究、底栏按钮）。
 *
 * - 悬停：标题色 6% 的底；按下再深一档（9%），给点击一个反馈。
 * - 键盘聚焦：内嵌描边（`ring-inset`）——最近研究是可滚动区域，外描边会被裁掉。
 *   颜色沿用侧边栏原有的 `evidence` 焦点色。
 */
export const HOVER_BG =
  'hover:bg-[color-mix(in_srgb,var(--text-title)_6%,transparent)] active:bg-[color-mix(in_srgb,var(--text-title)_9%,transparent)]'

export const FOCUS_RING = 'outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-evidence/60'

/** 空状态与边界状态里的胶囊按钮：主按钮（石墨色）与次按钮（描边浮起）。 */
export const PILL_PRIMARY =
  'inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-pill bg-btn-primary px-4 text-[13.5px] font-medium text-btn-primary-text no-underline shadow-btn-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-evidence'

export const PILL_GHOST =
  'inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-pill bg-toolbar-pill px-4 text-[13.5px] font-medium text-control no-underline shadow-toolbar-pill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-evidence'
