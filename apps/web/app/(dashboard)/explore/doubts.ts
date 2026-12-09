import type { DoubtInfo } from './components/ReportBody'

/**
 * 后端的存疑条目 → 按角标编号归组的存疑表。
 *
 * 同一角标被多个句子引用时后端会产出多条（每句一条）。按编号归组，但**每一处
 * 分开保留**：正文里的角标按自己所在的句子取理由（`ReportBody` 的 `doubtReasonFor`），条数给
 * 来源清单的「有 N 处引用存疑」用。研究页（流式结论）与报告页（落库结论）共用。
 */
export function buildDoubtMap(
  unsupported: readonly { footnote: number; sentence: string; reason: string }[],
): ReadonlyMap<number, DoubtInfo> {
  const map = new Map<number, DoubtInfo>()
  for (const u of unsupported) {
    const prev = map.get(u.footnote)
    map.set(u.footnote, {
      count: (prev?.count ?? 0) + 1,
      items: [...(prev?.items ?? []), { sentence: u.sentence, reason: u.reason }],
    })
  }
  return map
}
