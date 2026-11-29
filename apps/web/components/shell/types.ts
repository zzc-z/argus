/**
 * 新外壳的共享类型。
 *
 * 单独一个文件，因为 Sidebar 与 AppShell 都要用——放在其中任一个组件
 * 目录里都会让另一个 import 时形成跨组件依赖。
 */

/** 侧边栏「最近研究」列表里的一项。 */
export interface RecentResearch {
  /** 跳转地址（报告详情页）。 */
  href: string
  /** 报告标题（后端的 question）。 */
  title: string
  /** 正在跑的那条——前面带绿点。 */
  running?: boolean
  /** 这是一轮追问：`title` 只是追问内容，前面标「追问」。 */
  followUp?: boolean
  /** 完整标题（含原问题），给读屏用。没有就用 `title`。 */
  fullTitle?: string
}
