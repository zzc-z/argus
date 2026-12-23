import {
  BODY_TEXT,
  QUESTION,
  REFERENCES,
  RUN_ID,
  RESET_TEXT,
  UNSUPPORTED_SENTENCE,
  errorEvents,
  resetEvents,
  successEvents,
  turnLimitEvents,
} from './data/research'
import { gate, json, mockKey, networkFail, sse } from './fixtures/mockApi'
import { encodeSse } from './fixtures/sse'
import { expect, test, waitForHydration } from './fixtures/test'

/**
 * 研究主流程（`app/(dashboard)/explore`）。
 *
 * 这是前端最要紧的一条路径：提问 → 流式正文 → 引用角标 → 忠实度面板 →
 * 收尾统计。全部由 SSE 帧序列驱动。
 *
 * 每条用例都写了「哪种错误实现下它也会通过」——对应的断言要堵住那个洞。
 */

/** 提问接口的路径。 */
const ASK = '/api/v1/research/ask'

/** 资料 11 的全部切片（悬停角标时前端会拉）。 */
const CHUNKS = [
  {
    id: 101,
    chunk_index: 0,
    content: 'pgvector 在千万级向量下仍能保持稳定的召回延迟，运维成本几乎为零。',
    page: 4,
    start_offset: 0,
    end_offset: 36,
  },
]

/** 一次成功研究的 SSE body。 */
const SUCCESS_BODY = encodeSse(successEvents())

/** 提问一次，返回页面上的报告区。 */
async function askQuestion(page: import('@playwright/test').Page): Promise<void> {
  await page.getByRole('textbox', { name: '研究问题' }).fill(QUESTION)
  await page.getByRole('button', { name: '开始研究' }).click()
}

test.describe('研究主流程', () => {
  test('提问 → 完整报告：请求体正确、正文是三段拼起来的全文', async ({ page, api }) => {
    api.handlers[mockKey('POST', ASK)] = sse(SUCCESS_BODY)
    api.handlers[mockKey('GET', '/api/v1/sources/11/chunks')] = json(CHUNKS)

    await page.goto('/explore')

    // 请求体断言要在点击**之前**挂上监听——点完再等就晚了。
    const requestPromise = page.waitForRequest(
      (req) => req.url().includes(ASK) && req.method() === 'POST',
    )
    await askQuestion(page)

    // 报告区（article，aria-label「研究报告」）出现。
    const report = page.getByRole('article', { name: '研究报告' })
    await expect(report).toBeVisible()

    // **三段拼起来的完整文本**。只断言「最后一段在」会放过「delta 覆盖而不追加」
    // 的实现——那种实现下最后一段照样在，但前面的段没了。
    const text = (await report.textContent()) ?? ''
    for (const paragraph of BODY_TEXT) {
      expect(text).toContain(paragraph)
    }

    // 请求体的 question 必须等于输入值。
    const request = await requestPromise
    const body = request.postDataJSON() as { question?: string }
    expect(body.question).toBe(QUESTION)
  })

  test('引用角标：正文里的角标渲染成可点的按钮，弹出来源卡', async ({ page, api }) => {
    api.handlers[mockKey('POST', ASK)] = sse(SUCCESS_BODY)
    api.handlers[mockKey('GET', '/api/v1/sources/11/chunks')] = json(CHUNKS)

    await page.goto('/explore')
    await askQuestion(page)

    // 角标的可访问名是「引用 {n}」（argus.citation.label）。
    const badge = page.getByRole('button', { name: '引用 1' })
    await expect(badge).toBeVisible()

    // 悬停弹出来源卡：role="tooltip"，里面有来源名与原文。
    await badge.hover()
    const card = page.getByRole('tooltip').first()
    await expect(card).toBeVisible()
    await expect(card).toContainText(REFERENCES[0]?.title ?? '')

    // 第二个角标也在（reference 帧带两条引用）。
    await expect(page.getByRole('button', { name: '引用 2' })).toBeVisible()
  })

  test('忠实度面板：显示通过率，并列出那句没被支撑的句子与理由', async ({ page, api }) => {
    api.handlers[mockKey('POST', ASK)] = sse(SUCCESS_BODY)

    await page.goto('/explore')
    await askQuestion(page)

    // 面板的 aria-label 是「引用校验」。
    const panel = page.getByRole('status', { name: '引用校验' })
    await expect(panel).toBeVisible()

    // 2 条里 1 条有依据 → 通过率 50%。
    await expect(panel).toContainText('50%')
    // 摘要行：已判定 2 条，其中 1 条能在原文中找到支撑，1 条未能找到。
    await expect(panel).toContainText('已判定 2 条引用')
    // **那条没被支撑的句子与理由**。只断言计数会放过「面板只显示计数、
    // 不显示句子」的实现——用户看不到到底哪句话没根据。
    await expect(panel).toContainText(UNSUPPORTED_SENTENCE)
    await expect(panel).toContainText('原文中没有关于迁移时机的直接表述。')
  })

  test('运行中：停止按钮可见、输入框禁用；结束后恢复', async ({ page, api }) => {
    // 挂起这一轮，让「运行中」的状态能被断言。
    const g = gate(SUCCESS_BODY)
    api.handlers[mockKey('POST', ASK)] = g.handler

    await page.goto('/explore')
    await askQuestion(page)

    // 等请求真的到了 mock 层——那时 UI 已经切到「运行中」。
    await g.arrived

    // 运行中：右下角是「停止」而不是「发送」，追问框禁用。
    await expect(page.getByRole('button', { name: '停止研究' })).toBeVisible()
    await expect(page.getByRole('button', { name: '发送' })).toHaveCount(0)
    await expect(page.getByRole('textbox', { name: '继续追问' })).toBeDisabled()

    await g.release()

    // 结束后：停止按钮消失，发送按钮回来。
    await expect(page.getByRole('button', { name: '停止研究' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '发送' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: '继续追问' })).toBeEnabled()
  })

  test('流内 error：显示错误信息、结束运行态、还能重新提问', async ({ page, api }) => {
    api.handlers[mockKey('POST', ASK)] = sse(encodeSse(errorEvents()))

    await page.goto('/explore')
    await askQuestion(page)

    // 错误横幅（role="alert"）显示错误码与消息。
    //
    // 用 `.filter()` 限定「横幅」：页面里别的 role="alert"（进度卡里的失败提示）
    // 也匹配 `getByRole('alert')`，不限定就会拿到多个元素。
    const banner = page.getByRole('alert').filter({ hasText: 'llm_quota_exhausted' })
    await expect(banner).toContainText('账户余额或额度用完')
    await expect(banner).toContainText('请到服务商后台充值或续订')
    await expect(banner).toContainText('HTTP 429')
    await expect(banner).toContainText('厂商错误码 1113')

    // 失败的研究不能显示成「研究完成」
    const card = page.getByRole('region', { name: '研究进度' })
    await expect(card).toContainText('研究失败')
    await expect(card).not.toContainText('研究完成')

    // **运行态必须结束**——收到 error 后一直转圈是 stream.py 注释里点名的风险。
    await expect(page.getByRole('button', { name: '停止研究' })).toHaveCount(0)
    await expect(page.getByRole('textbox', { name: '继续追问' })).toBeEnabled()
  })

  test('连不上后端：用中文说明原因，不显示浏览器的英文报错', async ({ page, api }) => {
    api.handlers[mockKey('POST', ASK)] = networkFail()

    await page.goto('/explore')
    await askQuestion(page)

    const banner = page.getByRole('alert').filter({ hasText: 'network_error' })
    await expect(banner).toContainText('连不上后端服务')
    await expect(page.getByText('Failed to fetch')).toHaveCount(0)
  })

  test('HTTP 错误（开流前 503）：显示错误信息，不白屏', async ({ page, api }) => {
    api.handlers[mockKey('POST', ASK)] = async (route) => {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ detail: '并发已满，请稍后重试' }),
      })
    }

    await page.goto('/explore')
    await askQuestion(page)

    await expect(page.getByRole('alert').filter({ hasText: '并发已满' })).toContainText('并发已满')
    await expect(page.getByRole('button', { name: '停止研究' })).toHaveCount(0)
  })

  test('delta.reset：整轮重发不产生重复正文', async ({ page, api }) => {
    api.handlers[mockKey('POST', ASK)] = sse(encodeSse(resetEvents()))

    await page.goto('/explore')
    await askQuestion(page)

    const report = page.getByRole('article', { name: '研究报告' })
    await expect(report).toBeVisible()

    // 这一段被重发了一次——**只应出现一次**。
    const text = (await report.textContent()) ?? ''
    const occurrences = text.split(RESET_TEXT).length - 1
    expect(occurrences).toBe(1)
  })
})

/** 一条 node 帧。 */
function node(nodeId: string, lifecycle: string) {
  return { type: 'node', v: { node_id: nodeId, lifecycle, detail: '', elapsed_ms: 1200 } }
}

/**
 * 跑到一半的研究：后端检索一轮后先核对、再回去接着检索（`stages._run_analyst`），
 * 流在这里结束、没有 done——界面停在「进行中」。
 */
function midRunEvents() {
  const run = successEvents().find((e) => e.type === 'run')
  return encodeSse([
    ...(run ? [run] : []),
    node('supervisor', 'active'),
    node('supervisor', 'completed'),
    node('researcher', 'active'),
    node('researcher', 'completed'),
    node('analyst', 'active'),
    node('analyst', 'completed'),
    node('researcher', 'active'),
  ])
}

test.describe('研究进行中', () => {
  test('检索与核对交替时，核对证据不显示成已完成，标题跟着当前步骤', async ({ page, api }) => {
    api.handlers[mockKey('POST', ASK)] = sse(midRunEvents())

    await page.goto('/explore')
    await askQuestion(page)

    // 进度卡标题行（可展开的那个按钮）。
    const header = page.locator('button[aria-expanded]').filter({ hasText: '正在' }).first()
    await expect(header).toContainText('正在检索资料')
    // 后端仍在检索，核对只做了一部分：标成「同时进行中」，不能是「已完成」。
    const analystRow = page.getByText('核对证据', { exact: true }).locator('..')
    await expect(analystRow).toContainText('同时进行中')
    await expect(analystRow).not.toContainText('已完成')
  })

  test('研究进行中点侧边栏「新研究」：回到空白页，且不取消正在跑的那一轮', async ({ page, api }) => {
    api.handlers[mockKey('POST', ASK)] = sse(midRunEvents())
    // 服务端视角：这一轮还在跑（侧边栏读它给绿点与接回链接）。
    api.handlers[mockKey('GET', '/api/v1/research/runs/active')] = json({
      items: [{ run_id: RUN_ID, question: QUESTION }],
    })

    await page.goto('/explore')
    await askQuestion(page)
    await expect(page).toHaveURL(/run=/)

    await page.getByRole('link', { name: '新研究' }).first().click()

    await expect(page).not.toHaveURL(/run=/)
    await expect(page.getByRole('textbox', { name: '研究问题' })).toBeEditable()
    expect(api.called.filter((c) => c.startsWith('DELETE'))).toEqual([])

    // 侧边栏里带绿点的那条能点回去接上这一轮。
    await page.getByRole('complementary', { name: '主导航' }).getByRole('link', { name: QUESTION }).click()
    await expect(page).toHaveURL(new RegExp(`run=${RUN_ID}`))
  })

  test('开始研究后侧边栏的最近研究立刻出现这一轮', async ({ page, api }) => {
    let asked = false
    api.handlers[mockKey('POST', ASK)] = async (route) => {
      asked = true
      await sse(midRunEvents())(route)
    }
    // 提问前没有进行中的一轮，提问后有。
    api.handlers[mockKey('GET', '/api/v1/research/runs/active')] = async (route) => {
      await json({ items: asked ? [{ run_id: RUN_ID, question: QUESTION }] : [] })(route)
    }

    await page.goto('/explore')
    await waitForHydration(page)
    const sidebar = page.getByRole('complementary', { name: '主导航' })
    await expect(sidebar).not.toContainText(QUESTION)
    await askQuestion(page)

    await expect(sidebar).toContainText(QUESTION)
  })
})

test.describe('后台研究', () => {
  /**
   * 新建会话不再取消正在跑的那一轮，用户可能同时有两轮在后台跑。
   * 侧边栏只认「最近一轮」时，较早那轮在跑完前没有入口接回。
   */
  test('侧边栏列出每一轮进行中的研究，各自链到自己的 run', async ({ page, api }) => {
    api.handlers[mockKey('GET', '/api/v1/research/runs/active')] = json({
      items: [
        { run_id: 'run-newer', question: '较新的一轮' },
        { run_id: 'run-older', question: '较早的一轮' },
      ],
    })

    await page.goto('/library')
    await waitForHydration(page)
    const sidebar = page.getByRole('complementary', { name: '主导航' })

    await expect(sidebar.getByRole('link', { name: '较新的一轮' })).toHaveAttribute('href', '/explore?run=run-newer')
    await expect(sidebar.getByRole('link', { name: '较早的一轮' })).toHaveAttribute('href', '/explore?run=run-older')
  })
})

test.describe('轮数用尽与正文截断', () => {
  /**
   * 「正文被截断」与「已达轮数上限」是两件事（2026-12-08）。
   *
   * 轮数用尽时模型被强制收尾，写出的是**完整**的答案，只是没有继续
   * 检索。混同会让用户在一份完整的报告上看到「已截断」。
   */
  test('轮数用尽：显示「已达轮数上限」，不显示「已截断」', async ({ page, api }) => {
    api.handlers[mockKey('POST', ASK)] = sse(encodeSse(turnLimitEvents()))

    await page.goto('/explore')
    await waitForHydration(page)
    await askQuestion(page)

    const summary = page.getByText(/会话 sess-e2e|已��轮数上限|已截断/).first()
    await expect(summary).toBeVisible()
    await expect(page.getByText(/已截断/)).toHaveCount(0)
    await expect(page.getByText(/已达轮数上限/)).toBeVisible()
  })
})

test.describe('悬停角标时被引句的荧光笔', () => {
  /** 当前铺着荧光笔的被引句（`CitationHighlight` 展开态的类名）。 */
  const ACTIVE_HIGHLIGHT = 'span[class*="inset_0_-9px_0_var(--green-highlight)"]'

  /**
   * 模型的中文输出习惯是「句号后接角标」与「粗体后接角标」（2026-12-07 统计开发库
   * 9 份报告：164 个角标里分别有 59 个、28 个）。只测「角标在句号前」会放过
   * 「这两种写法都不亮」的实现。
   */
  const TEXTS = [
    '第一句不该亮，pgvector 的召回延迟稳定。[1]',
    '\n\n**量级上亿后应迁移到 Qdrant。**[2]',
  ]

  test('角标紧跟句号或粗体时，悬停也会亮出前面那一句', async ({ page, api }) => {
    const events = successEvents().filter((e) => e.type !== 'delta')
    const doneAt = events.findIndex((e) => e.type === 'done')
    const deltas = TEXTS.map((text) => ({ type: 'delta', v: { node_id: 'writer', text } }))
    api.handlers[mockKey('POST', ASK)] = sse(
      encodeSse([...events.slice(0, doneAt), ...deltas, ...events.slice(doneAt)]),
    )
    api.handlers[mockKey('GET', '/api/v1/sources/11/chunks')] = json(CHUNKS)
    api.handlers[mockKey('GET', '/api/v1/sources/12/chunks')] = json([])

    await page.goto('/explore')
    await askQuestion(page)
    const report = page.getByRole('article', { name: '研究报告' })

    await report.getByRole('button', { name: '引用 1' }).hover()
    // 只亮最后一个分句：整句都亮说明边界没切对。
    await expect(report.locator(ACTIVE_HIGHLIGHT)).toHaveText(['pgvector 的召回延迟稳定。'])

    // 引用 1 的来源卡会盖住下一段的引用 2：先移开鼠标等它收起。
    await page.mouse.move(0, 0)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await report.getByRole('button', { name: '引用 2' }).hover()
    await expect(report.locator(ACTIVE_HIGHLIGHT)).toHaveText(['量级上亿后应迁移到 Qdrant。'])
  })

  /**
   * 技术报告里句中夹行内代码很常见（2026-12-08 报告 6：36 个角标里 18 个只亮半句或不亮）。
   * 只看角标前那一段纯文字的实现：第一句只亮「排查慢查询。」，第二句一个字都不亮。
   */
  test('被引句中间夹着行内代码、或角标紧跟行内代码时，整句都亮', async ({ page, api }) => {
    const events = successEvents().filter((e) => e.type !== 'delta')
    const doneAt = events.findIndex((e) => e.type === 'done')
    const texts = ['先看计划，再用 `EXPLAIN ANALYZE` 排查慢查询。[1]', '\n\n性能排查用 `EXPLAIN ANALYZE` [2]']
    const deltas = texts.map((text) => ({ type: 'delta', v: { node_id: 'writer', text } }))
    api.handlers[mockKey('POST', ASK)] = sse(
      encodeSse([...events.slice(0, doneAt), ...deltas, ...events.slice(doneAt)]),
    )
    api.handlers[mockKey('GET', '/api/v1/sources/11/chunks')] = json(CHUNKS)
    api.handlers[mockKey('GET', '/api/v1/sources/12/chunks')] = json([])

    await page.goto('/explore')
    await askQuestion(page)
    const report = page.getByRole('article', { name: '研究报告' })

    await report.getByRole('button', { name: '引用 1' }).hover()
    await expect(report.locator(ACTIVE_HIGHLIGHT)).toHaveText(['再用 EXPLAIN ANALYZE 排查慢查询。'])

    await page.mouse.move(0, 0)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await report.getByRole('button', { name: '引用 2' }).hover()
    await expect(report.locator(ACTIVE_HIGHLIGHT)).toHaveText(['性能排查用 EXPLAIN ANALYZE'])
  })

  /**
   * 来源卡里是整段切片（500 字上下），用户要的是「支撑这句话的那一小段」标绿。
   * 前端按被引句的数字 / 英文术语 / 中文词去原文里找重合最多的句子。
   * 反例实现：卡里不标 → 红；整段都标 → 文本对不上，也红。
   */
  test('来源卡里，支撑被引句的那句原文标绿', async ({ page, api }) => {
    const events = successEvents().filter((e) => e.type !== 'delta')
    const doneAt = events.findIndex((e) => e.type === 'done')
    const deltas = [{ type: 'delta', v: { node_id: 'writer', text: '峰值显存带宽为 1,792 GB/s = 1.792 TB/s [1]' } }]
    api.handlers[mockKey('POST', ASK)] = sse(
      encodeSse([...events.slice(0, doneAt), ...deltas, ...events.slice(doneAt)]),
    )
    const content =
      'PAM3 is the foundational signaling technology for GDDR7 DRAM. ' +
      // PDF 解析出的正文在句中断行：换行不是句子边界。
      'The GeForce RTX 5090 ships with 28 Gbps GDDR7 memory and delivers 1.792 TB/sec peak\nmemory bandwidth. ' +
      'The GeForce RTX 5080 delivers 960 GB/sec of peak memory bandwidth.'
    api.handlers[mockKey('GET', '/api/v1/sources/11/chunks')] = json([{ ...CHUNKS[0], content }])
    api.handlers[mockKey('GET', '/api/v1/sources/12/chunks')] = json([])

    await page.goto('/explore')
    await askQuestion(page)
    const report = page.getByRole('article', { name: '研究报告' })

    await report.getByRole('button', { name: '引用 1' }).hover()
    const card = page.getByRole('tooltip')
    await expect(card).toContainText('960 GB/sec')
    await expect(card.locator(ACTIVE_HIGHLIGHT)).toHaveText([
      'The GeForce RTX 5090 ships with 28 Gbps GDDR7 memory and delivers 1.792 TB/sec peak memory bandwidth.',
    ])
  })

  /**
   * 数字里的千分位逗号、小数点、版本号不是分句边界（2026-12-08 报告 1：
   * 「1,792 GB/s = 1.792 TB/s [5]」只亮了「792 TB/s」）。
   */
  test('数字里的逗号、小数点不算分句边界', async ({ page, api }) => {
    const events = successEvents().filter((e) => e.type !== 'delta')
    const doneAt = events.findIndex((e) => e.type === 'done')
    const texts = ['峰值带宽为 1,792 GB/s = 1.792 TB/s [1]', '\n\n结论不变。pgvector 0.8.0 起支持迭代扫描。[2]']
    // 报告 3 的写法：引号里的句子以句号结尾，角标在右引号后面——只亮了一个「”」。
    const quoted = '\n\n原文写道：“到 2025 年，智能算力占比达到 35%。”[1]'
    const deltas = [...texts, quoted].map((text) => ({ type: 'delta', v: { node_id: 'writer', text } }))
    api.handlers[mockKey('POST', ASK)] = sse(
      encodeSse([...events.slice(0, doneAt), ...deltas, ...events.slice(doneAt)]),
    )
    api.handlers[mockKey('GET', '/api/v1/sources/11/chunks')] = json(CHUNKS)
    api.handlers[mockKey('GET', '/api/v1/sources/12/chunks')] = json([])

    await page.goto('/explore')
    await askQuestion(page)
    const report = page.getByRole('article', { name: '研究报告' })
    const cite1 = report.getByRole('button', { name: '引用 1' })

    await cite1.first().hover()
    await expect(report.locator(ACTIVE_HIGHLIGHT)).toHaveText(['峰值带宽为 1,792 GB/s = 1.792 TB/s'])

    await page.mouse.move(0, 0)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await report.getByRole('button', { name: '引用 2' }).hover()
    await expect(report.locator(ACTIVE_HIGHLIGHT)).toHaveText(['pgvector 0.8.0 起支持迭代扫描。'])

    await page.mouse.move(0, 0)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await cite1.last().hover()
    await expect(report.locator(ACTIVE_HIGHLIGHT)).toHaveText(['智能算力占比达到 35%。”'])
  })
})

test.describe('存疑按每一处角标标注', () => {
  /**
   * 同一个 [1] 在两句里各出现一次，只有第二句被判存疑。
   *
   * 后端按「每一处」判（footnote + 句子），前端曾按编号合并——第一处的 [1]
   * 也标成存疑、理由显示第二处的（2026-12-09 用户截图：k8s 报告第五节的 [1]
   * 显示「未给出三条限制」，实际存疑的是第二节那一处）。
   */
  const TEXTS = ['第一处说法有原文依据。[1]', '\n\n第二处说法没有依据。[1]']
  const DOUBT_REASON = '原文没有提到第二处的说法。'

  test('只有被判存疑的那一处显示存疑，同编号的其他角标不受牵连', async ({ page, api }) => {
    const base = successEvents().filter((e) => e.type !== 'delta' && e.type !== 'faithfulness')
    const doneAt = base.findIndex((e) => e.type === 'done')
    const deltas = TEXTS.map((text) => ({ type: 'delta', v: { node_id: 'writer', text } }))
    const faithfulness = {
      type: 'faithfulness',
      v: {
        checked: 2,
        supported: 1,
        unsupported: [
          { footnote: 1, variant: 1, sentence: '第二处说法没有依据。[1]', reason: DOUBT_REASON },
        ],
        missing: [],
        skipped: false,
        reason: '',
      },
    }
    api.handlers[mockKey('POST', ASK)] = sse(
      encodeSse([...base.slice(0, doneAt), ...deltas, ...base.slice(doneAt), faithfulness]),
    )
    api.handlers[mockKey('GET', '/api/v1/sources/11/chunks')] = json(CHUNKS)

    await page.goto('/explore')
    await askQuestion(page)
    const report = page.getByRole('article', { name: '研究报告' })
    await expect(page.getByRole('status', { name: '引用校验' })).toBeVisible()
    const badges = report.getByRole('button', { name: '引用 1' })
    await expect(badges).toHaveCount(2)

    await badges.nth(0).hover()
    const first = page.getByRole('tooltip').first()
    await expect(first).toBeVisible()
    await expect(first).not.toContainText('这处引用存疑')

    await page.mouse.move(0, 0)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await badges.nth(1).hover()
    const second = page.getByRole('tooltip').first()
    await expect(second).toContainText('这处引用存疑')
    await expect(second).toContainText(DOUBT_REASON)
  })
})

test('只核对了一部分引用时，说明还有几条没核对、为什么', async ({ page, api }) => {
  const reason = '另有 5 条没有核对成功（模型输出过长被截断）'
  const events = successEvents().map((e) =>
    e.type === 'faithfulness'
      ? { ...e, v: { checked: 15, supported: 15, unsupported: [], missing: [], skipped: false, reason } }
      : e,
  )
  api.handlers[mockKey('POST', ASK)] = sse(encodeSse(events))

  await page.goto('/explore')
  await askQuestion(page)

  const panel = page.getByRole('status', { name: '引用校验' })
  await expect(panel).toContainText('已判定 15 条引用')
  await expect(panel).toContainText(reason)

  await expect(page.getByText('报告已写完', { exact: true })).toBeVisible()
  await expect(page.getByText('每处引用都核对过')).toHaveCount(0)
})

const fixVerdict = (unsupported: unknown[]) => ({
  checked: 2,
  supported: 2 - unsupported.length,
  unsupported,
  missing: [],
  skipped: false,
  reason: '',
})

test.describe('存疑句修正（BE-22）', () => {
  const citation = {
    n: 1,
    chunk_id: 101,
    source_id: 11,
    chunk_index: 0,
    page: 4,
    title: REFERENCES[0]?.title ?? '资料',
    excerpt: '摘录',
    cite_count: 2,
    url: '',
    version_label: '',
  }
  const doubt = {
    footnote: 1,
    variant: 1,
    sentence: '第二处说法存疑。[1]',
    reason: '原文没有第二处的说法。',
    channel: 'llm',
  }
  const reportWith = (unsupported: unknown[]) => ({
    id: 78,
    question: '修正存疑',
    title: null,
    parent_report_id: null,
    pinned_at: null,
    session_id: 'sess-e2e-0001',
    input_tokens: 1,
    output_tokens: 1,
    elapsed_ms: 1,
    created_at: '2026-12-09T00:00:00Z',
    truncated: false,
    citation_count: 1,
    content: '第一处说法有依据。[1]\n\n第二处说法存疑。[1]',
    citations: [citation],
    faithfulness: fixVerdict(unsupported),
  })

  test('点「修正这句」：复核通过就换掉那一句、不再标存疑', async ({ page, api }) => {
    let sent: unknown = null
    api.handlers[mockKey('GET', '/api/v1/reports/:report_id')] = json(reportWith([doubt]))
    api.handlers[mockKey('GET', '/api/v1/sources/11/chunks')] = json(CHUNKS)
    api.handlers[mockKey('POST', '/api/v1/reports/78/doubts/fix')] = async (route) => {
      sent = route.request().postDataJSON()
      await json({
        fixed: true,
        reason: '',
        content: '第一处说法有依据。[1]\n\n第二处说法收窄了。[1]',
        faithfulness: fixVerdict([]),
      })(route)
    }

    await page.goto('/report/78')
    const badges = page.getByRole('button', { name: '引用 1' })
    await badges.nth(1).hover()
    await page.getByRole('button', { name: '修正这句' }).click()

    await expect(page.getByRole('article')).toContainText('第二处说法收窄了。')
    await expect(page.getByRole('article')).not.toContainText('第二处说法存疑。')
    expect(sent).toEqual({ footnote: 1, variant: 1 })
    await page.mouse.move(0, 0)
    await badges.nth(1).hover()
    await expect(page.getByRole('tooltip').first()).not.toContainText('这处引用存疑')
  })

  test('复核没过：正文不动，卡片里说明原因', async ({ page, api }) => {
    api.handlers[mockKey('GET', '/api/v1/reports/:report_id')] = json(reportWith([doubt]))
    api.handlers[mockKey('GET', '/api/v1/sources/11/chunks')] = json(CHUNKS)
    api.handlers[mockKey('POST', '/api/v1/reports/78/doubts/fix')] = json({
      fixed: false,
      reason: '改写后仍无法在原文中找到支持，原文未改',
      content: '第一处说法有依据。[1]\n\n第二处说法存疑。[1]',
      faithfulness: fixVerdict([doubt]),
    })

    await page.goto('/report/78')
    await page.getByRole('button', { name: '引用 1' }).nth(1).hover()
    await page.getByRole('button', { name: '修正这句' }).click()

    await expect(page.getByRole('tooltip').first()).toContainText('改写后仍无法在原文中找到支持')
    await expect(page.getByRole('article')).toContainText('第二处说法存疑。')
  })

  test('复核没过后卡片收起再打开，原因还在', async ({ page, api }) => {
    api.handlers[mockKey('GET', '/api/v1/reports/:report_id')] = json(reportWith([doubt]))
    api.handlers[mockKey('GET', '/api/v1/sources/11/chunks')] = json(CHUNKS)
    api.handlers[mockKey('POST', '/api/v1/reports/78/doubts/fix')] = json({
      fixed: false,
      reason: '改写后仍无法在原文中找到支持，原文未改',
      content: '第一处说法有依据。[1]\n\n第二处说法存疑。[1]',
      faithfulness: fixVerdict([doubt]),
    })

    await page.goto('/report/78')
    const badge = page.getByRole('button', { name: '引用 1' }).nth(1)
    await badge.hover()
    await page.getByRole('button', { name: '修正这句' }).click()
    await expect(page.getByRole('tooltip').first()).toContainText('改写后仍无法在原文中找到支持')

    await page.mouse.move(0, 0)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await badge.hover()
    await expect(page.getByRole('tooltip').first()).toContainText('改写后仍无法在原文中找到支持')
  })

  test('键盘：聚焦角标后按 Tab 进入卡片、能到「修正这句」，Esc 收起回到角标', async ({ page, api }) => {
    api.handlers[mockKey('GET', '/api/v1/reports/:report_id')] = json(reportWith([doubt]))
    api.handlers[mockKey('GET', '/api/v1/sources/11/chunks')] = json(CHUNKS)

    await page.goto('/report/78')
    const badge = page.getByRole('button', { name: '引用 1' }).nth(1)
    await badge.focus()
    await expect(page.getByRole('tooltip').first()).toContainText('这处引用存疑')
    // 卡片里第一个可聚焦的是标题（去资料库的链接），其次才是「修正这句」。
    const title = page.getByRole('tooltip').getByRole('link', { name: /在资料库中查看/ })
    const fixButton = page.getByRole('button', { name: '修正这句' })
    await page.keyboard.press('Tab')
    await expect(title).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(fixButton).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Shift+Tab')
    await expect(badge).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(title).toBeFocused()

    await page.keyboard.press('Escape')
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await expect(badge).toBeFocused()
  })

  test('表格行里的存疑没有修正按钮', async ({ page, api }) => {
    api.handlers[mockKey('GET', '/api/v1/reports/:report_id')] = json({
      ...reportWith([{ ...doubt, variant: 0, sentence: '| 营收 | 翻倍且创新高[1] |' }]),
      content: '| 指标 | 值 |\n|---|---|\n| 营收 | 翻倍且创新高[1] |',
    })
    api.handlers[mockKey('GET', '/api/v1/sources/11/chunks')] = json(CHUNKS)

    await page.goto('/report/78')
    await page.getByRole('button', { name: '引用 1' }).first().hover()
    await expect(page.getByRole('tooltip').first()).toContainText('这处引用存疑')
    await expect(page.getByRole('button', { name: '修正这句' })).toHaveCount(0)
  })

  test('数字通道判出的存疑没有修正按钮', async ({ page, api }) => {
    api.handlers[mockKey('GET', '/api/v1/reports/:report_id')] = json(
      reportWith([{ ...doubt, channel: 'numeric' }]),
    )
    api.handlers[mockKey('GET', '/api/v1/sources/11/chunks')] = json(CHUNKS)

    await page.goto('/report/78')
    await page.getByRole('button', { name: '引用 1' }).nth(1).hover()
    await expect(page.getByRole('tooltip').first()).toContainText('这处引用存疑')
    await expect(page.getByRole('button', { name: '修正这句' })).toHaveCount(0)
  })
})

test.describe('存疑结论落库与剪角标（BE-20 / BE-21）', () => {
  test('faithfulness 帧带 revised_content 时，正文换成剪过角标的版本', async ({ page, api }) => {
    const base = successEvents().filter((e) => e.type !== 'delta' && e.type !== 'faithfulness')
    const doneAt = base.findIndex((e) => e.type === 'done')
    const delta = { type: 'delta', v: { node_id: 'writer', text: '迭代扫描会继续往下扫。[1][2]' } }
    const faithfulness = {
      type: 'faithfulness',
      v: {
        checked: 1,
        supported: 1,
        unsupported: [],
        missing: [],
        skipped: false,
        reason: '',
        revised_content: '迭代扫描会继续往下扫。[1]',
      },
    }
    api.handlers[mockKey('POST', ASK)] = sse(
      encodeSse([...base.slice(0, doneAt), delta, ...base.slice(doneAt), faithfulness]),
    )

    await page.goto('/explore')
    await askQuestion(page)
    const report = page.getByRole('article', { name: '研究报告' })

    await expect(page.getByRole('status', { name: '引用校验' })).toBeVisible()
    await expect(report.getByRole('button', { name: '引用 1' })).toBeVisible()
    // 只看「正文里有没有 [2]」会放过「换了正文但旧角标没清」——这里要的是它彻底消失。
    await expect(report.getByRole('button', { name: '引用 2' })).toHaveCount(0)
  })

  test('报告页按存下来的结论标出存疑的那一处', async ({ page, api }) => {
    const citation = {
      n: 1,
      chunk_id: 101,
      source_id: 11,
      chunk_index: 0,
      page: 4,
      title: REFERENCES[0]?.title ?? '资料',
      excerpt: '摘录',
      cite_count: 2,
      url: '',
      version_label: '',
    }
    api.handlers[mockKey('GET', '/api/v1/reports/:report_id')] = json({
      id: 77,
      question: '报告页的存疑',
      title: null,
      parent_report_id: null,
      pinned_at: null,
      session_id: 'sess-e2e-0001',
      input_tokens: 1,
      output_tokens: 1,
      elapsed_ms: 1,
      created_at: '2026-12-09T00:00:00Z',
      truncated: false,
      citation_count: 1,
      content: '第一处说法有依据。[1]\n\n第二处说法存疑。[1]',
      citations: [citation],
      faithfulness: {
        checked: 2,
        supported: 1,
        unsupported: [
          {
            footnote: 1,
            variant: 1,
            sentence: '第二处说法存疑。[1]',
            reason: '原文没有第二处的说法。',
            channel: 'llm',
          },
        ],
        missing: [],
        skipped: false,
        reason: '',
      },
    })
    api.handlers[mockKey('GET', '/api/v1/sources/11/chunks')] = json(CHUNKS)

    await page.goto('/report/77')
    const badges = page.getByRole('button', { name: '引用 1' })
    await expect(badges).toHaveCount(2)

    await badges.nth(1).hover()
    const card = page.getByRole('tooltip').first()
    await expect(card).toContainText('这处引用存疑')
    await expect(card).toContainText('原文没有第二处的说法。')

    await page.mouse.move(0, 0)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await badges.nth(0).hover()
    await expect(page.getByRole('tooltip').first()).not.toContainText('这处引用存疑')
  })

  for (const { name, model, shown } of [
    { name: '报告页写出撰写报告的模型', model: 'z-ai/glm-5.3:free', shown: 1 },
    { name: '没存模型名的旧报告不显示这一段', model: null, shown: 0 },
  ]) {
    test(name, async ({ page, api }) => {
      api.handlers[mockKey('GET', '/api/v1/reports/:report_id')] = json({
        id: 78,
        question: '报告的模型',
        title: null,
        parent_report_id: null,
        pinned_at: null,
        session_id: 'sess-e2e-0002',
        input_tokens: 1,
        output_tokens: 1,
        elapsed_ms: 1000,
        created_at: '2026-12-22T00:00:00Z',
        model,
        truncated: false,
        citation_count: 0,
        content: '正文。',
        citations: [],
        faithfulness: null,
      })

      await page.goto('/report/78')
      await expect(page.getByText('完成，')).toBeVisible()
      await expect(page.getByText('由 z-ai/glm-5.3:free 撰写')).toHaveCount(shown)
      await expect(page.getByText('撰写')).toHaveCount(shown)
    })
  }
})
