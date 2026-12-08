/**
 * 来源卡里「支撑被引句的那句原文」：按关键词重合找。
 *
 * 来源卡显示的是整段切片（500 字上下），用户要一眼看到报告里那句话对应原文哪一句。
 * 后端不给支撑片段（引用表只有 chunk 级），所以前端按被引句与原文句子的关键词重合打分：
 *
 * - **数字**（去掉千分位逗号：`1,792` → `1792`）权重最高：数字对上了几乎就是那一句；
 * - **英文词**（≥2 个字母、去掉常见虚词）；
 * - **中文双字词**（相邻两个汉字）。
 *
 * 中文报告概括英文原文、又没有数字和术语时对不上，那时不标——宁可不标，不乱标。
 */

export interface Terms {
  numbers: ReadonlySet<string>
  words: ReadonlySet<string>
  bigrams: ReadonlySet<string>
}

const NUMBER_RE = /\d+(?:[.,]\d+)*/g
const WORD_RE = /[a-z][a-z0-9_-]*/g
const CJK_RUN_RE = /[一-鿿]+/g
const STOPWORDS = new Set([
  'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'in', 'is', 'it',
  'of', 'on', 'or', 'that', 'the', 'this', 'to', 'was', 'with',
])

/** 数字权重：一个数字对上 = 三个词对上。 */
const NUMBER_WEIGHT = 3
/** 最低分：至少一个数字，或三个词 / 双字词对上，才算找到了。 */
export const MIN_SUPPORT_SCORE = 3

export function termsOf(text: string): Terms {
  const lower = text.toLowerCase()
  const numbers = new Set(
    [...lower.matchAll(NUMBER_RE)].flatMap((m) => {
      const n = m[0].replaceAll(/,(?=\d{3}(?!\d))/g, '')
      // 一位整数（「第 1 页」「3 个」）太常见，当不了证据。
      return n.length >= 2 || n.includes('.') ? [n] : []
    }),
  )
  const words = new Set(
    [...lower.matchAll(WORD_RE)].flatMap((m) => (m[0].length >= 2 && !STOPWORDS.has(m[0]) ? [m[0]] : [])),
  )
  const bigrams = new Set(
    [...text.matchAll(CJK_RUN_RE)].flatMap((m) =>
      Array.from({ length: Math.max(m[0].length - 1, 0) }, (_, i) => m[0].slice(i, i + 2)),
    ),
  )
  return { numbers, words, bigrams }
}

function overlap(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  return [...a].filter((x) => b.has(x)).length
}

export function supportScore(lead: Terms, sentence: Terms): number {
  return (
    overlap(lead.numbers, sentence.numbers) * NUMBER_WEIGHT +
    overlap(lead.words, sentence.words) +
    overlap(lead.bigrams, sentence.bigrams)
  )
}

/**
 * 切句：中文句末标点之后，或英文句号后面跟空白处。
 * 小数点、版本号（`1.792`、`0.8.0`）后面不是空白，不会被切开。
 * 换行不算边界：PDF 解析出的正文在句子中间断行（段落之间本来就是不同的块）。
 * 切出的片段首尾相接、拼起来等于原文。粗体 / 行内代码标记成对出现之前不切，
 * 免得切断 `**…**` 让标记原样露出来。
 */
export function splitSentences(text: string): string[] {
  const raw = text.split(/(?<=[。！？；!?])|(?<=\.)(?=\s)/)
  const merged: string[] = []
  let pending = ''
  for (const piece of raw) {
    pending += piece
    const bold = pending.split('**').length - 1
    const code = pending.split('`').length - 1
    if (bold % 2 === 0 && code % 2 === 0) {
      merged.push(pending)
      pending = ''
    }
  }
  if (pending) merged.push(pending)
  return merged
}

/** 原文里最高的句子得分；低于 {@link MIN_SUPPORT_SCORE} 返回 0（不标）。 */
export function bestSupportScore(text: string, lead: Terms): number {
  const best = Math.max(0, ...splitSentences(text).map((s) => supportScore(lead, termsOf(s))))
  return best >= MIN_SUPPORT_SCORE ? best : 0
}
