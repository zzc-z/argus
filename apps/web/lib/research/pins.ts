/**
 * 置顶会话（侧边栏「最近研究」）——**旧的本地方案**。
 *
 * 后端已经有置顶字段了（`pinned_at`，`docs/TODO-backend.md` BE-8），现在的
 * 置顶记在后端。这个文件留着是为了**迁移**旧数据：后端字段上线前，置顶存
 * 在浏览器本地，键是 `argus.pinnedThreads.<userId>`，值是**原问题文本**。
 *
 * 迁移由 `migrateLocalPins` 做：拿到用户 id 与报告列表后，把本地那几条按
 * **原问题文本**找回对应的**根报告**，调后端置顶接口；成功才清本地键。
 *
 * 原本这里还有一套「读本地置顶 + 切换置顶」的 hook（`usePinnedThreads`），
 * 那是置顶还在本地时的实现。迁到后端后它没有调用方了，已删除——
 * 留着会让人以为本地方案还在生效。
 */

const KEY_PREFIX = 'argus.pinnedThreads.'
const EMPTY = '[]'

function storageKey(userId: number): string {
  return `${KEY_PREFIX}${userId}`
}

/** 本地数据被手改坏了就当没有置顶——这只是界面偏好，不值得打断用户。 */
function parse(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

/**
 * 读出本地存的旧置顶（原问题文本，新置顶的在前）。没有就是空数组。
 *
 * 只在迁移时用一次。
 */
export function readLocalPins(userId: number): string[] {
  return parse(window.localStorage.getItem(storageKey(userId)) ?? EMPTY)
}

/**
 * 清掉本地存的旧置顶。**只在后端置顶成功之后调**——先清本地再置顶，
 * 中途失败用户的置顶信息就永久丢了。
 */
export function clearLocalPins(userId: number): void {
  window.localStorage.removeItem(storageKey(userId))
}
