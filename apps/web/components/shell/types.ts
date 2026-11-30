/**
 * 新外壳的共享类型。
 *
 * 单独一个文件，因为 Sidebar、RecentList 与 AppShell 都要用——放在其中任一个
 * 组件目录里都会让另一个 import 时形成跨组件依赖。
 */

/** 会话里的一轮（一份报告）。 */
export interface RecentRound {
  /** 报告 id（删除用）。 */
  id: number
  /** 报告详情页地址。 */
  href: string
  /** 显示的标题：首问是原问题，追问轮是追问内容。 */
  title: string
  /** 这是一轮追问（前面标「追问」）。 */
  followUp: boolean
  /** 完整问题（含原问题），给读屏用。 */
  fullTitle: string
}

/**
 * 侧边栏「最近研究」里的一个会话：同一原问题下的多轮追问归成一组
 * （归组规则见 `lib/research/threads.ts`）。
 */
export interface RecentThread {
  key: string
  /** 组标题：原问题。 */
  title: string
  /** 点组标题去哪：最新一轮的报告；正在跑的那条去研究页。 */
  href: string
  /** 正在跑的那条——前面带绿点，没有操作菜单（还没落盘，删不了）。 */
  running?: boolean
  /** 已置顶：排在最近研究最上面（正在跑的那条之后），行尾带图钉。 */
  pinned?: boolean
  /** 各轮，新的在前。正在跑的那条为空数组。 */
  rounds: RecentRound[]
}

/** 置顶 / 取消置顶一个会话（按 `RecentThread.key`）。 */
export type TogglePin = (key: string) => void

/** 删除一组报告。返回 true = 全部删掉。 */
export type DeleteReports = (ids: number[]) => Promise<boolean>
