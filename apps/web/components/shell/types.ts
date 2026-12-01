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
  /** 显示的标题：用户改过的标题优先；否则首问是原问题，追问轮是追问内容。 */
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
  /** 组标题：根报告的标题（用户改过就用改过的，否则原问题）。 */
  title: string
  /** 点组标题去哪：最新一轮的报告；正在跑的那条去研究页。 */
  href: string
  /** 正在跑的那条——前面带绿点，没有操作菜单（还没落盘，删不了）。 */
  running?: boolean
  /** 已置顶：排在最近研究最上面（正在跑的那条之后），行尾带图钉。 */
  pinned?: boolean
  /** 置顶时间（ISO 8601）。置顶的组按它倒序——新置顶的在前。 */
  pinnedAt?: string
  /**
   * 根报告 id。**置顶记在根报告上**（后端 `pinned_at` 是报告的字段），
   * 所以置顶 / 取消置顶都按这个 id 调接口。正在跑的那条没有（还没落盘）。
   */
  rootReportId?: number
  /** 最新一轮的创建时间（ISO 8601），行左上角的小日期用。正在跑的那条没有。 */
  latestAt?: string
  /** 各轮，新的在前。正在跑的那条为空数组。 */
  rounds: RecentRound[]
}

/**
 * 置顶 / 取消置顶一个会话（按**根报告 id**）。
 *
 * 失败时内部已经提示过，调用方不用管返回值。
 */
export type TogglePin = (reportId: number) => Promise<void>

/** 删除一组报告。返回 true = 全部删掉。 */
export type DeleteReports = (ids: number[]) => Promise<boolean>

/** 改一份报告的标题。返回 true = 改成功。 */
export type RenameReport = (reportId: number, title: string) => Promise<boolean>
