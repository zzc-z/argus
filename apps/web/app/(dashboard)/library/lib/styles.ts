/**
 * 资料库各组件共用的几段阴影 / 按钮样式（完整类名字符串，Tailwind 照常扫描）。
 *
 * 设计稿的发丝线是 `0 0 0 .5px rgba(0,0,0,α)`，暗色里换成 `rgba(255,255,255,α')`。
 * tokens 里只有 `--ring`（α = .09）一档；其余 α 档用 `color-mix(var(--text-title) α)`
 * 跟着主题走（亮色 = 石墨 α，暗色 = 近白 α），与设置页同一写法。
 * 顶部内高光 `inset 0 1px 0 #fff` 用 `var(--bg-surface)`：亮色是白，暗色与玻璃底同色。
 */

/** 主按钮（石墨胶囊）的阴影，token `--btn-primary-shadow`。 */
export const BTN_PRIMARY_SHADOW = 'shadow-btn-primary'

/** 次按钮的阴影：发丝线 .16 + 顶部内高光 + 浮起 1px。 */
export const BTN_SECONDARY_SHADOW =
  'shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--text-title)_16%,transparent),inset_0_1px_0_var(--bg-surface),0_1px_2px_rgb(0_0_0/0.05)]'

/** 筛选下拉 / 分页「下一页」：发丝线 .14 + 顶部内高光。 */
export const CONTROL_SHADOW =
  'shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--text-title)_14%,transparent),inset_0_1px_0_var(--bg-surface)]'

/** 分段控件里选中项的阴影。 */
export const SEGMENT_ACTIVE_SHADOW =
  'shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--text-title)_10%,transparent),0_1px_2px_rgb(0_0_0/0.06)]'

/** 白底小卡片（引用它的研究）的发丝线 .08。 */
export const CARD_RING_SHADOW =
  'shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--text-title)_8%,transparent)]'

/** 引用胶囊（「被 N 份研究引用」）的发丝线 .12。 */
export const CHIP_RING_SHADOW =
  'shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--text-title)_12%,transparent)]'

/**
 * 白色大列表的外圈：`--ring` 发丝线 + 1px 浮起。
 *
 * **两层必须写进同一个 shadow 值**：`shadow-[…]` 与 `shadow-list` 这类工具类
 * 写的是同一个 `--tw-shadow` 变量，叠两个类只有一个生效（另一层静默丢失）。
 */
export const LIST_SHADOW = 'shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-list)]'

/** 步骤卡 / 队列列表：与 LIST_SHADOW 同形，浮起稍重（.05）。 */
export const CARD_SHADOW = 'shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-card)]'

/** 添加资料弹窗的阴影：发丝线 .18 + 双层大投影。 */
export const DIALOG_SHADOW =
  'shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--text-title)_18%,transparent),inset_0_1px_0_var(--bg-surface),0_30px_80px_rgb(20_22_26/0.28),0_8px_24px_rgb(20_22_26/0.12)]'

/** 次按钮的整套类（高度由调用方给）。 */
export const BTN_SECONDARY = `bg-glass ${BTN_SECONDARY_SHADOW}`

/** 文本型按钮的聚焦环：所有 appearance-none / 透明底的小按钮共用。 */
export const FOCUS_RING = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-evidence'
