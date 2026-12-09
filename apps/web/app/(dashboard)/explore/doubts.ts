import type { DoubtInfo } from './components/ReportBody'
import type { DoubtFixResultV } from '@/lib/api/reports'

/** 修正一处存疑：`(脚注号, 变体序号)` → 后端的结果。没有落库的报告 id 时不给。 */
export type DoubtFixer = (footnote: number, variant: number) => Promise<DoubtFixResultV>

/**
 * 后端的存疑条目 → 按角标编号归组的存疑表。
 *
 * 同一角标被多个句子引用时后端会产出多条（每句一条）。按编号归组，但**每一处
 * 分开保留**：正文里的角标按自己所在的句子取理由（`ReportBody` 的 `doubtFor`），条数给
 * 来源清单的「有 N 处引用存疑」用。研究页（流式结论）与报告页（落库结论）共用。
 *
 * `fix` 挂在每一处上，来源卡据此显示「修正这句」——见 `fixable`。
 */
/**
 * 能不能给「修正这句」（与后端 `doubt_fix` 的拒绝条件一致）：
 * - 数字通道判出的不给：数字对不上是内容错，让模型改可能改成另一个错数；
 * - 表格行不给：没有句号，整行被当成一句，改写会丢掉表格结构。
 */
function fixable(u: { sentence: string; channel?: string }): boolean {
  return u.channel !== 'numeric' && !u.sentence.includes('|')
}

export function buildDoubtMap(
  unsupported: readonly {
    footnote: number
    variant: number
    sentence: string
    reason: string
    channel?: string
  }[],
  fix?: DoubtFixer,
): ReadonlyMap<number, DoubtInfo> {
  const map = new Map<number, DoubtInfo>()
  for (const u of unsupported) {
    const prev = map.get(u.footnote)
    const item = {
      sentence: u.sentence,
      reason: u.reason,
      fix: fix && fixable(u) ? () => fix(u.footnote, u.variant) : undefined,
    }
    map.set(u.footnote, {
      count: (prev?.count ?? 0) + 1,
      items: [...(prev?.items ?? []), item],
    })
  }
  return map
}
