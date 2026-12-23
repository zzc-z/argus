/* eslint-disable react-hooks/rules-of-hooks -- Playwright 的 fixture 回调参数就叫 `use`，与 React Hook 同名；这里的 `use` 不是 Hook。 */
/* oxlint-disable react-hooks/rules-of-hooks -- 同上：Playwright 的 fixture 回调参数叫 `use`，不是 React Hook。 */
import { expect, test as base, type Page } from '@playwright/test'

import { LOCALE_COOKIE } from '@/lib/i18n/config'
import { THEME_COOKIE } from '@/lib/theme/config'

import { error, json, mockApi, mockKey, type MockApi, type MockHandlers } from './mockApi'

/**
 * 扩展后的 `test`。
 *
 * 自动做两件事：
 *
 * 1. **固定语言与主题**：写 `argus.locale=zh-CN` 与 `argus.theme=light` 两个 cookie。
 *    不固定的话断言文案会随测试机的系统语言变；固定主题是因为根 layout
 *    要读主题 cookie 出 `<html data-theme>`，不固定会带上一次运行的值。
 * 2. **注册网络 mock**：任何 `/api/v1/**` 请求都被拦下。未登记的请求会让
 *    用例失败（见 `mockApi` 的 `onUnhandled`）。
 *
 * ## 为什么 mock 挂在 `page` 上而不是单独的 fixture
 *
 * Playwright 的 fixture 是**惰性**的：只有用例在参数里解构了它才会被 setup。
 * 把 mock 挂在单独的 `api` fixture 上，会出现「用例没解构 `api` → mock 根本没
 * 注册 → 请求打到真的后端 → 连不上」——而且**不报错**，只是页面显示
 * 「连不上服务端」。这种失败很难看出根因。
 *
 * 所以 mock 注册在**覆盖 `page` fixture** 里：无论用例解构了什么，`page`
 * 一定会被 setup，mock 一定注册。`api` fixture 只是把那张 handler 表
 * 递给用例用。
 */

/** 各接口路径。用常量而不是字面量——同一路径在几处出现。 */
const ME = '/api/v1/me'
const REPORTS = '/api/v1/reports'
const SOURCES = '/api/v1/sources'
const RUNS_ACTIVE = '/api/v1/research/runs/active'
const SETTINGS_STATUS = '/api/v1/settings/status'
const SETTINGS_CREDENTIALS = '/api/v1/settings/credentials'
const HEALTHZ = '/api/v1/healthz'

/** 设置页 mock 里的模型名。三个字段用同一个值。 */
const MODEL = 'claude-sonnet-5'

/** 前端跑在的地址。与 `playwright.config.ts` 的 `baseURL` 一致。 */
const BASE_URL = 'http://localhost:3100'

/** 接回某一轮的路径（run id 是参数）。 */
const RUN_STREAM = '/api/v1/research/runs/:run_id/stream'

/** 一条报告摘要（字段按 `lib/api/reports.ts` 的 `ReportSummaryV`）。 */
const REPORT = {
  id: 77,
  question: 'e2e 的一次研究',
  title: null,
  parent_report_id: null,
  pinned_at: null,
  session_id: 'sess-e2e-0001',
  input_tokens: 1200,
  output_tokens: 340,
  elapsed_ms: 8600,
  created_at: '2026-12-05T00:00:00Z',
  truncated: false,
  citation_count: 2,
}

/**
 * 这次用例的网络 mock 状态。
 *
 * 按 `Page` 存：覆盖 `page` fixture 时建，`api` fixture 取。
 */
interface ApiState extends MockApi {
  /** 活的 handler 表——用例改它就换掉了那个接口的响应。 */
  handlers: MockHandlers
}

const apiStates = new WeakMap<Page, ApiState>()

/** 默认的 handler 表。key 是「方法 + 空格 + 路径」。 */
export function defaultHandlers(): MockHandlers {
  return {
    // 登录态探针。200 = 已登录；未登录的场景在用例里改这一条。
    [mockKey('GET', ME)]: json({
      id: 1,
      email: 'e2e@example.com',
      display_name: 'e2e',
      avatar_url: null,
    }),

    // 侧边栏「最近研究」与各页首屏列表。
    //
    // 报告列表**给一条**（不是空）：侧边栏的「查找研究记录」链接只在有
    // 最近研究时才渲染（`RecentList` 的 `threads.length === 0` 直接返回 null），
    // 空列表会让那条入口消失。
    [mockKey('GET', REPORTS)]: json({ items: [REPORT], total: 1, limit: 20, offset: 0 }),
    [mockKey('GET', SOURCES)]: json({ items: [], total: 0 }),
    [mockKey('GET', RUNS_ACTIVE)]: json({ items: [] }),

    // 通知中心的存活探针。
    [mockKey('GET', HEALTHZ)]: json({
      status: 'ok',
      service: 'argus-api',
      version: '0.1.0',
      detail: null,
    }),

    /**
     * 接回某一轮。
     *
     * 提问之后 run id 会写进 URL（`?run=`），`useRunSession` 的 effect 依赖
     * 整个 session，run id 一变就重跑 → 前端会**再发一次**这个请求，
     * 后端把那一轮重放一遍。所以这条一定要 mock，否则「未 mock 的请求」
     * 会让用例红。
     *
     * 默认回 404（那一轮不存在）——`openStream` 对 404 是静默忽略的，
     * 界面保留 POST 那一轮的内容。要测重放就在用例里覆盖成同样的帧序列。
     */
    [mockKey('GET', RUN_STREAM)]: error(404, '这次研究已不存在'),

    /**
     * 取消一轮（点「停止研究」时调）。
     *
     * 默认回 200——取消失败会让页面显示一条红色横幅（「没能取消这一轮研究」），
     * 那会干扰「运行中」那条用例的断言。
     */
    [mockKey('DELETE', '/api/v1/research/runs/:run_id')]: json({ ok: true }),

    /**
     * 某份资料的全部切片（悬停角标时预取、点角标时拉）。
     *
     * 默认给空数组——拉不到切片时界面退回 120 字的 excerpt，不报错。
     * 要断言原文内容就在用例里覆盖它。
     */
    [mockKey('GET', '/api/v1/sources/:source_id/chunks')]: json([]),

    /**
     * 单份报告的详情。
     *
     * 知识图谱页要读每份报告的引用关系，所以它会逐个拉详情
     * （`useGraphData` 的 `fetchDetails`）。
     */
    [mockKey('GET', '/api/v1/reports/:report_id')]: json({
      ...REPORT,
      content: '',
      citations: [],
    }),

    // 设置页的两个接口。
    [mockKey('GET', SETTINGS_STATUS)]: json({
      providers: [],
      vector_index: { source_count: 0, chunk_count: 0, embedded_chunk_count: 0 },
    }),
    [mockKey('GET', SETTINGS_CREDENTIALS)]: json({
      anthropic_api_key: { configured: false, source: 'none' },
      anthropic_base_url: { configured: false, source: 'none' },
      tavily_api_key: { configured: false, source: 'none' },
      firecrawl_api_key: { configured: false, source: 'none' },
      embedding_api_key: { configured: false, source: 'none' },
      embedding_base_url: { configured: false, source: 'none' },
      anthropic_api_key_value: null,
      anthropic_base_url_value: null,
      tavily_api_key_value: null,
      firecrawl_api_key_value: null,
      embedding_api_key_value: null,
      user_anthropic_base_url: null,
      user_embedding_base_url: null,
      user_tavily_base_url: null,
      user_firecrawl_base_url: null,
      anthropic_complex_model: MODEL,
      anthropic_default_model: MODEL,
      anthropic_critic_model: MODEL,
      embedding_model: 'text-embedding-3-small',
      critic_equals_writer: true,
      masked_key_fields: [],
    }),
  }
}

export interface Fixtures {
  /**
   * 这次注册的网络 mock。
   *
   * `handlers` 是**活的**：改 `api.handlers[key] = handler` 就换掉了那个接口的
   * 响应（见 `mockApi` 的说明——handler 表在请求到达时才读，不必重新注册路由）。
   */
  api: ApiState
}

/**
 * 等 React 水合完。
 *
 * 没水合时点 `<Link>` 不会触发客户端导航——Next.js 的 `onClick` 处理器
 * 还没挂上，点下去只是个普通 `<a>` 的默认行为（整页跳）。
 *
 * 标志是 DOM 节点上的 `__reactFiber$*` 属性——React 水合时挂上去的。
 * （Next.js 16 的 App Router **没有** `__next` 属性，也没有 `__NEXT_DATA__`，
 * 那些是旧版 Pages Router 的标志，别按它们写。）
 *
 * 导出给用例用：任何「点了链接再断言」的场景都要先等它。
 */
export async function waitForHydration(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const root = document.querySelector('body > div')
    if (!root) return false
    return Object.keys(root).some((key) => key.startsWith('__reactFiber$'))
  })
}

export const test = base.extend<Fixtures>({
  /**
   * 覆盖 `page`：在这里做「每条用例都要做」的 setup。
   *
   * 覆盖 `page`（而不是加一个独立 fixture）是为了保证**每条用例都注册 mock**——
   * Playwright 的 fixture 是惰性的，独立的 fixture 只在被解构时才 setup。
   */
  page: async ({ page, context }, use) => {
    // 语言与主题写死：不写的话断言文案随测试机的系统语言变。
    await context.addCookies([
      { name: LOCALE_COOKIE, value: 'zh-CN', url: BASE_URL },
      { name: THEME_COOKIE, value: 'light', url: BASE_URL },
    ])

    const handlers = defaultHandlers()
    const api = await mockApi(page, handlers)
    apiStates.set(page, { ...api, handlers })

    await use(page)

    // **未 mock 的请求要让用例红。** 页面新加了一个接口而 mock 没跟上时，
    // 宁可红，也不要白屏还显示绿。
    expect(api.unexpected, '有请求没被 mock 覆盖——页面新加了接口？补上 mock').toEqual([])
  },

  api: async ({ page }, use) => {
    const state = apiStates.get(page)
    if (!state) throw new Error('mock 没注册——page fixture 没跑？')
    await use(state)
  },
})

export { expect } from '@playwright/test'
