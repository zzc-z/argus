/**
 * 带到研究页的提问草稿。
 *
 * 别的页面（研究空间的提问框）想「在研究页里问这个问题」时写一条，研究页挂载时取走并填进
 * 输入框——用户在研究页确认后再发送，不替用户自动发起。
 *
 * 用 sessionStorage 而不是 URL 参数：问题原文不进地址栏和浏览历史；只在本标签页内有效，
 * 读一次就删。
 */

const KEY = 'argus.research.draft'

/** 草稿的来处。发送时靠它把空间里的「待认领」改成实际发出的文本（用户可能改过草稿）。 */
export interface DraftOrigin {
  userId: number
  spaceId: string
  /** 对应那条待认领记录的 `at`。 */
  at: number
}

export interface ResearchDraft {
  question: string
  origin: DraftOrigin
}

export function setResearchDraft(draft: ResearchDraft): void {
  window.sessionStorage.setItem(KEY, JSON.stringify(draft))
}

/** 取走草稿（读完即删）。没有时返回 null。 */
export function takeResearchDraft(): ResearchDraft | null {
  const value = window.sessionStorage.getItem(KEY)
  if (value === null) return null
  window.sessionStorage.removeItem(KEY)
  // 只有 `setResearchDraft` 写这个键，形状由它保证。
  return JSON.parse(value) as ResearchDraft
}
