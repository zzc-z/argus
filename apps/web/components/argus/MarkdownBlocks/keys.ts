/**
 * 给一组内容派生互不相同的 key。
 *
 * 内容相同的两项要能区分开（两份一模一样的段落是可能的），所以同内容
 * 的第 N 项带 `#N` 后缀。同样的输入永远得到同样的 key——这是 key 稳定
 * 的前提，比数组下标可靠（下标会随中间插入而错位）。
 */
export function occurrenceKeys(items: readonly string[]): string[] {
  const seen = new Map<string, number>()
  return items.map((item) => {
    const count = seen.get(item) ?? 0
    seen.set(item, count + 1)
    return `${item}#${count}`
  })
}
