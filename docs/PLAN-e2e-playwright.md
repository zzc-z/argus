# 前端 e2e 测试实施方案（Playwright）

> 2026-12-05 起草，2026-12-05 实施。实施过程中修正了方案里的几处判断，
> 修正处都在下文标了「**已实测**」或「实施时的修正」。
> 约束：e2e 只测行为，不测视觉（`AGENTS.md` 已补这条）。设计稿还原仍然靠人工目测。

## 0. 结论

- 在 `apps/web` 下加 `@playwright/test`，测试放在 `apps/web/e2e/`，**只跑 Chromium**。
- **不启动 Python 后端**。用 `page.route` 拦截浏览器发往 `/api/v1/**` 的请求，返回固定数据。SSE 也返回一段固定的帧序列。
- 第一批 20 条用例，覆盖登录守卫、主要页面能打开、explore 研究主流程（流式正文 → 引用角标 → 忠实度面板）、流内错误、HTTP 错误、`delta.reset`。
- CI 新增独立的 `e2e` job：先 `next build` 再 `next start`，失败时上传 HTML 报告和 trace。
- 每条核心用例都要做一次「故意改坏组件，确认测试变红」，再改回来。**✅ 已做**——4 处变异全部变红，还原后仍绿；见 §6。
- **已实测**：自带 Chromium（CI 用的那个）20/20 全绿，连跑 5 轮无抖动。

---

## 1. 现状（本机实测）

| 项 | 现状 | 依据 |
| --- | --- | --- |
| 前端栈 | Next.js 16.3.7 + React 19.3，pnpm 9.15.9，Node 26.13.1 | `apps/web/package.json`、`node -v` |
| 测试 | **前端没有任何测试**：没有 `test` 脚本，没有 `@playwright/test` 直接依赖（它只是 lockfile 里的间接依赖，在 `pnpm-lock.yaml:2014`） | `apps/web/package.json` |
| CI | 有 `api` / `audit` / `web`（lint + `tsc --noEmit`）/ `mutation` 四个 job，**没有 e2e** | `.github/workflows/ci.yml` |
| 鉴权 | 只有 GitHub OAuth。`AuthGuard` 是 client 组件，请求 `GET /api/v1/me`：200 视为已登录，401 视为未登录 | `apps/web/app/(dashboard)/components/AuthGuard/index.tsx:49`、`apps/api/app/gateway/users.py:21` |
| 数据请求 | 都从浏览器发出（explore、reports 页面都是 `'use client'`），全部带 `credentials: 'include'`；API_BASE 默认 `http://localhost:8000`，可用 `NEXT_PUBLIC_API_BASE` 覆盖 | `lib/api/client.ts` |
| SSE | 用 `fetch` + `ReadableStream` 读流，**不是 `EventSource`**。按 `\n\n` 分帧，每帧 `data: {"type": ..., "v": {...}}` | `lib/api/client.ts`（`consumeSse`）、`apps/api/app/services/stream.py:255-262` |
| SSE 契约 | 前端类型在 `lib/api/sse.ts`，唯一事实源是后端 `stream.py` | `lib/api/sse.ts` 文件头 |
| 定位属性 | `data-testid` 只有 4 个（都在 library 页）；`aria-label` 有 131 处，explore 的输入框、发送、停止、忠实度面板、报告区都有 | `grep` 实测 |
| 语言 | 默认 `zh-CN`，可选 `en`，偏好存在 cookie `argus.locale` 里 | `lib/i18n/config.ts` |

**关键点**：数据请求全在浏览器里发，所以 Playwright 在浏览器这一层拦截就能拦到全部请求，不需要 mock 服务端。

---

## 2. 查到的成熟做法

### 2.1 Playwright 官方最佳实践（playwright.dev/docs/best-practices）

- **测用户能看到的行为**，不测实现细节（函数名、数组、CSS class）。
- **每条测试互相隔离**：各自有独立的 storage 和 cookie，公共步骤放进 `beforeEach`。
- **不测自己控制不了的第三方**，用 `page.route` + `route.fulfill` 替掉。
- **定位器优先 `getByRole`**，其次 text、test id；不用 XPath 和 CSS 选择器。
- **用 web-first 断言**（`await expect(locator).toBeVisible()`，自带重试），不要手动 `isVisible()` 再去 `expect`。
- **CI 失败看 trace**，不看视频和截图。trace 配成「首次重试时录制」，不要每条都录（太重）。
- **CI 只装需要的浏览器**，例如只装 Chromium。

### 2.2 Next.js 官方 Playwright 指南（nextjs.org/docs/app/guides/testing/playwright，2026-12-02 更新）

- 推荐**对生产构建跑测试**（`build` + `start`），这样更接近真实运行；也可以让 Playwright 的 `webServer` 自动拉起服务。
- 注册 `page.route` 会**关掉浏览器 HTTP 缓存**，Chromium 会带上 `Cache-Control: no-cache`。在 `next dev` 下这会绕过服务端缓存。对我们影响不大：页面数据本来就是客户端拉取的。
- `getByRole` 默认排除隐藏元素，对 Cache Components 保留在 DOM 里的旧页面更稳。

### 2.3 Playwright 官方 GitHub Actions 模板（playwright.dev/docs/ci-intro）

- 步骤：checkout → setup-node → 装依赖 → `playwright install --with-deps` → `playwright test` → `upload-artifact` 上传 `playwright-report/`（条件 `!cancelled()`）。
- 超时用配置里的 `globalTimeout`，不在 job 上设 `timeout-minutes`，这样超时后报告仍会生成。
- 报告和 trace 里可能有敏感数据，只传到可信的 artifact 存储。

### 2.4 Vercel ai-chatbot（chatbot.ai-sdk.dev/docs/customization/testing）

- 同类产品（流式 AI 对话）的 e2e 做法：
  - 用 Playwright，测试放在 `tests/`
  - 把「新建对话」「发消息」「等生成结束」这些动作封装成 page object（`tests/pages/chat.ts`）
  - **模型换成 mock**：按 prompt 返回固定的分块序列，再用 `simulateReadableStream` 加上延迟
- 断言的是最终结果，例如 `expect(assistantMessage.content).toContain("It's just green duh!")`，没有逐 token 断言。

### 2.5 模拟 SSE 的限制（Playwright issue #43373、#44159）

- `route.fulfill()` 的 `body` 只能是 `string | Buffer`，**响应体一次性到达**，测试没法控制「先推一帧、等一下、再推下一帧」。官方给的变通方法是：用 `route.continue({ url })` 把请求转给本地一个按节奏写帧的 mock server。
- issue 里出问题的是 `EventSource`：流结束后它 3 秒自动重连，同一批事件会再收一遍。
- 同类开源项目的做法：google/adk-samples 的 `web/e2e/helpers/mock-a2a.ts` 就是从 fixture 文件拼出整段 SSE body，用 `route.fulfill` 一次返回。

---

## 3. 我的判断（方案取舍）

| 决策 | 选择 | 理由 |
| --- | --- | --- |
| mock 层 | **网络层**（`page.route`），不 mock 模型 | ai-chatbot 能在模型层 mock，是因为它的前后端都在 Next 里。argus 的后端是独立的 Python 服务，前端唯一的依赖面就是 HTTP + SSE 契约，所以在网络层替换最直接 |
| mock 的匹配范围 | **glob（`**/api/v1/**`），不拼 `API_BASE`** | 见 §4.2 的「为什么用 glob」——本地 `.env.local` 把地址设成 `127.0.0.1`，而测试进程不加载它，拼绝对地址会一条都拦不到 |
| SSE 怎么模拟 | `route.fulfill` 一次返回整段帧 | argus 用的是 `fetch`，不是 `EventSource`，所以没有 #44159 里的自动重连问题。前端按 `\n\n` 分帧，一次到达和分批到达走的是同一段解析代码。要测的是「帧序列 → 最终 UI」。**已实测**：用后端自己的 `encode_frame` 跑一遍，输出与 `encodeSse` 逐字节相同 |
| 中间状态（运行中、停止按钮） | handler 里先 `await` 一个由测试控制的 Promise，再 fulfill | 不需要逐帧推送，只要让响应「晚点到」，就能断言运行中的 UI；测试放行后再断言最终结果 |
| 逐帧到达的时序 | **本期不做** | 需要额外起一个 mock server（官方变通法）。现在没有哪个 bug 是靠它才能发现的，等真遇到再加（YAGNI） |
| 服务器模式 | CI：`build` + `start`；本地：`reuseExistingServer`，复用已经开着的 `pnpm dev` | 照 Next 官方建议对生产构建测。本地复用 dev server，改完马上能跑。⚠️ dev 模式要预热路由，见 §8.1 坑 2 |
| 浏览器 | 只用 Chromium | 官方建议只装需要的浏览器；argus 是个人项目，没有跨浏览器需求。**本地装不动时可切系统 Chrome**：`PW_USE_SYSTEM_CHROME=1` |
| 定位器 | `getByRole` + 可访问名称，取不到再用 `getByLabel` / `getByPlaceholder`；**不新增 `data-testid`** | 现有 131 处 `aria-label` 已经够用。要是哪里取不到，说明那里的可访问性本身有缺口，该补 `aria-label`，不该补 testid |
| 语言 | 测试上下文固定 cookie `argus.locale=zh-CN` + `argus.theme=light` | 让断言文案稳定；不依赖测试机的系统语言。主题也要固定——根 layout 要读主题 cookie 出 `<html data-theme>` |
| fixture 的类型 | mock 数据**从 `lib/api/sse.ts` 导入类型** | 后端改了契约、前端类型跟着改了，但 fixture 没改时，`tsc` 会直接报错，fixture 不会悄悄跟契约脱节 |
| 未匹配的请求 | 默认 handler 对任何没登记的 `/api/v1/**` 请求**直接让测试失败** | 大声报错：页面新加了一个请求而 mock 没覆盖时，宁可红，也不要白屏还显示绿。**实测有效**：它当场抓出了通知中心的 `/healthz` 与知识图谱的 `/reports/{id}` |

**刻意不做**：
- 视觉回归（截图比对、颜色、尺寸）
- 跨浏览器
- 连真实后端的全链路测试
- 性能测试
- a11y 自动扫描（axe）：可以以后单独评估，不混进本期

---

## 4. 目录与文件（实施后的实际结构）

```
apps/web/
├── playwright.config.ts          # 新增
├── e2e/
│   ├── fixtures/
│   │   ├── test.ts               # 扩展 test：注册 mock、固定语言主题、默认 handler 表
│   │   ├── mockApi.ts            # page.route 的注册、CORS 预检、路径参数匹配、挂起点
│   │   └── sse.ts                # 把事件数组编码成 SSE body（与 stream.py::encode_frame 同格式）
│   ├── data/
│   │   └── research.ts           # 一组固定的研究帧序列（类型从 lib/api/sse.ts 导入）
│   ├── globalSetup.ts            # 预热所有路由（避开 dev 的按需编译）
│   ├── auth.spec.ts
│   ├── navigation.spec.ts
│   └── explore.spec.ts
└── package.json                  # 加 devDependency 与 3 个脚本
```

仓库根 `.gitignore` 加上 `playwright-report/`、`test-results/`（`apps/web` 下没有单独的 `.gitignore`）。

### 4.1 `playwright.config.ts` 要点

```ts
import { defineConfig, devices } from '@playwright/test'

/** 避开日常 dev 的 3000，CI 与本地都不撞端口。 */
const PORT = 3100

const isCI = !!process.env.CI
/** 本地可用系统装的 Chrome 代替下载的 Chromium（本机下载只有 ~1MB/s）。 */
const useSystemChrome = process.env.PW_USE_SYSTEM_CHROME === '1'

export default defineConfig({
  testDir: './e2e',
  // 预热所有路由（dev 模式的按需编译会冲掉导航，见 §8.1 坑 2）
  globalSetup: './e2e/globalSetup.ts',
  fullyParallel: true,
  forbidOnly: isCI,               // CI 上禁止遗留 test.only
  retries: isCI ? 2 : 0,
  workers: isCI ? 1 : undefined,
  globalTimeout: 10 * 60 * 1000,
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
  },
  projects: [{
    name: 'chromium',
    use: { ...devices['Desktop Chrome'], ...(useSystemChrome ? { channel: 'chrome' } : {}) },
  }],
  webServer: {
    command: isCI ? `pnpm build && pnpm start --port ${PORT}` : `pnpm dev --port ${PORT}`,
    // ⚠️ 探测打的是这个 url，不是 baseURL。argus 没有 `/` 路由（404），
    // 而 Playwright 的 isURLAvailable 要求状态码 < 404——404 会被当成
    // 「还没起来」，探测一直重试到超时。见 §8.1 坑 3。
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: !isCI,
    timeout: 180 * 1000,
  },
})
```

> **已实测**：`pnpm dev` 与 `pnpm start` 都把 `--port` 透传给 next
> （`next start --help` 里有 `-p, --port`）。CI 模式（`CI=true`，走
> `build` + `start`）跑的是生产构建，20 条用例全绿。

### 4.2 `mockApi` 的形状

**实测后的两点修正**（原方案与实现不符）：

1. **匹配用 glob，不用 `API_BASE` 拼绝对地址。** 前端的地址来自
   `NEXT_PUBLIC_API_BASE`，本地 `apps/web/.env.local` 把它设成了
   `http://127.0.0.1:8000`；而 Playwright 的测试进程**不加载 `.env.local`**——
   在 Node 里 import `API_BASE` 拿到的是缺省值 `http://localhost:8000`，
   与浏览器实际请求的地址对不上，`page.route` 会一条都拦不到。
   所以匹配 `**/api/v1/**`：**请求路径**才是契约的一部分，源不是。
2. **预检（OPTIONS）走同一个路径**，所以也在拦截范围内。handler 里单独处理
   OPTIONS，回的响应头要与真实后端一致（`Access-Control-Allow-Origin` 回显
   Origin、`Access-Control-Allow-Credentials: true`），否则浏览器不放行正式请求。
   `Access-Control-Max-Age: 600` 让浏览器缓存预检结果。

```ts
// apps/web/e2e/fixtures/mockApi.ts
export async function mockApi(page, handlers, options = {}) {
  const called: string[] = []
  const unexpected: string[] = []

  await page.route(API_GLOB, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())

    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, body: '', headers: preflightHeaders(request) })
      return
    }

    const handler = findHandler(handlers, request.method(), pathname)
    if (!handler) {
      unexpected.push(key)
      return route.fulfill({ status: 599, body: `e2e: 未 mock 的请求 ${key}` })
    }
    called.push(key)
    return handler(route)
  })

  return { called, unexpected }
}
```

**handler 表是「活的」**：路由回调在**请求到达时**才读 `handlers`，
所以用例里改 `api.handlers[key] = handler` 就换掉了那个接口的响应，
不必重新注册路由（`page.route` 是叠加不是替换，重复注册会让旧 handler
仍然生效）。

**支持路径参数**：key 里的 `:id` 匹配一段。`/api/v1/reports/:id` 覆盖
`/api/v1/reports/77`。精确匹配优先。

默认 handler（实施时逐页打开看实际请求补齐的）：

| 请求 | 返回 |
| --- | --- |
| `GET /api/v1/me` | 200，`{ id: 1, email: 'e2e@example.com', display_name: 'e2e', avatar_url: null }`（字段按 `apps/api/app/schemas/user.py:9-19`） |
| `POST /api/v1/research/ask` | 200，`content-type: text/event-stream`，body 为 `data/research.ts` 编码后的帧 |
| `GET /api/v1/research/runs/:run_id/stream` | 404。**提问之后 run id 会写进 URL，前端因此重连一次**（`useRunSession` 的 effect 依赖整个 session，run id 一变就重跑）。默认 404 是安全的：`openStream` 对 404 静默忽略，界面保留 POST 那一轮的内容 |
| `DELETE /api/v1/research/runs/:run_id` | 200。点「停止研究」时调。默认成功——取消失败会弹红色横幅，干扰「运行中」那条用例 |
| `GET /api/v1/research/runs/latest` | 200，`{ run_id: null }` |
| `GET /api/v1/reports` | 200，`{ items: [], total: 0, limit: 20, offset: 0 }` |
| `GET /api/v1/sources` | 200，`{ items: [], total: 0 }` |
| `GET /api/v1/sources/:source_id/chunks` | 200，`[]`。悬停角标时预取、点角标时拉 |
| `GET /api/v1/settings/status` | 200，最小状态 |
| `GET /api/v1/settings/credentials` | 200，全 `configured: false` |

### 4.3 SSE 编码

```ts
// 与 apps/api/app/services/stream.py::encode_frame 一致
export const encodeSse = (events: SseFrame[]) =>
  events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('')
```

**已实测**：用后端自己的 `encode_frame` 跑一遍，输出与 `encodeSse` **逐字节相同**
（含帧尾的 `\n\n`）。后端 `asdict()` 出的字段名与 `lib/api/sse.ts` 的类型一一对应。

`data/research.ts` 的帧序列（类型从 `lib/api/sse.ts` 导入）：

1. `run`：`run_id`、`question`
2. `node`：几个节点状态
3. `tool_call` × 2：start / end
4. `reference`：两条引用 `[1]`、`[2]`（字段 `n / chunk_id / source_id / chunk_index / page / title / excerpt / recall`，见 `citation.py:58-72`）
5. `delta` × 3：正文分三段，含 `[1]`、`[2]` 角标
6. `done`：`session_id`、`elapsed_ms`、`turns`、tokens、`report_id`
7. `faithfulness`：`checked: 2, supported: 1`，`unsupported` 一条（`footnote: 2` 加句子和原因）

⚠️ **后端先发 `done` 再发 `faithfulness`**（`agent.py`：先 `yield ledger.done()`
再 `_settle()`）。前端在两者之间显示「校验中」——这是 `FaithfulnessPanel`
存在的理由，mock 的帧顺序必须照这个来。

---

## 5. 第一批用例（实施后的实际清单）

每条都写明：「哪种错误实现下它也会通过」→ 用什么断言堵住。

### auth.spec.ts（4 条）

| # | 用例 | 关键断言 | 防的错误实现 |
| --- | --- | --- | --- |
| A1 | 未登录访问 `/explore` | `/me` 返回 401 → 跳到 `/login?next=…`，**看不到**「想研究什么？」标题 | 守卫失效、页面照常渲染 |
| A2 | 已登录访问 `/explore` | 研究输入框（`textbox`，可访问名「研究问题」）可见 | 守卫误拦已登录用户 |
| A3 | `/me` 返回 500 | 显示「连不上服务端」+ 重试按钮，**URL 仍是 `/explore`** | 把 500 当成未登录、把用户踢去 OAuth |
| A4 | `/me` 网络失败 | 与 A3 一样归为「问不到」，不跳登录页 | 同上 |

A3 与 A4 分成两条：它们走的是 `UserContext.refresh` 的**不同分支**
（`isUnauthorized` 判 401 vs 其他），合成一条时只测到其中一条。

### navigation.spec.ts（9 条）

| # | 用例 | 关键断言 | 防的错误实现 |
| --- | --- | --- | --- |
| N1–N4 | 侧边栏逐页打开（研究空间 / 知识图谱 / 资料库 / 概览） | 每页 URL 正确，页面标题可见；**没有 page error**（监听 `page.on('pageerror')`） | 路由改名后链接没更新；页面抛错只显示 error boundary |
| N5 | 账户菜单 → 设置 | URL 是 `/settings`，页面标题可见 | 菜单项的 `href` 写错 |
| N6 | 账户菜单 → 通知中心 | URL 是 `/notifications` | 同上 |
| N7 | 侧边栏「查找」→ 研究记录 | URL 是 `/reports` | 同上 |
| N8 | 旧地址 `/sources` | **308** 跳到 `/library`（`next.config.js` 的 redirects） | 删掉重定向，分享出去的旧链接失效 |
| N9 | 未登录访问 `/library` | 跳到 `/login?next=…` | 守卫只护了 `/explore` |

**合计 20 条**（auth 4 + navigation 9 + explore 7）。

⚠️ **N1–N4 是四条独立用例，不是一条循环点四页**。Playwright 的用例要互相
隔离：一条用例里连点四页时，前一页留下的状态会渗进后一页（例如某个组件的
缓存让后一页不再发请求）。

### explore.spec.ts（7 条，核心）

| # | 用例 | 关键断言 | 防的错误实现 |
| --- | --- | --- | --- |
| E1 | 提问 → 完整报告 | 请求体 `question` 等于输入值 → 报告区（`article`，aria-label「研究报告」）出现**三段正文拼起来的完整文本** | delta 只保留最后一段；请求体字段名错了 |
| E2 | 引用角标 | 角标渲染成 `button`（可访问名「引用 1」），悬停弹出 `role="tooltip"` 的来源卡，含来源名 | reference 先于 delta 到达时角标没关联上 |
| E3 | 忠实度面板 | 面板（`role="status"`，aria-label「引用校验」）显示 50%、「已判定 2 条引用」，并列出那句 unsupported 的句子与理由 | 面板只显示计数、不显示句子；`unsupported` 字段名漂移 |
| E4 | 运行中状态 | handler 挂起时：停止按钮可见、发送按钮消失、追问框禁用；放行后全部恢复 | 流结束后 UI 卡在运行中 |
| E5 | 流内 error 事件 | 帧序列以 `error` 结尾 → 横幅显示错误码与消息，运行状态结束（停止按钮消失） | 收到 error 后一直转圈（`stream.py:229-235` 写的就是这个风险） |
| E6 | HTTP 错误（503） | 横幅显示后端的 `detail`，不白屏 | HTTP 层错误没接住 |
| E7 | `delta.reset` | 整轮重发后那段正文**只出现一次** | reset 没处理，同一段正文出现两遍 |

⚠️ **E1 断言正文时不带 `[n]`**：角标在页面上是一个 `button`，文本是 `1`
而不是 `[1]`。fixture 里另有一份 `BODY_TEXT`（无角标）专门用于文本断言。

⚠️ **E4 的「运行中」靠挂起 handler 得到**：`route.fulfill` 的 body 一次性
到达，测试控制不了「先推一帧、等一下、再推一帧」，但**能让响应晚点到**——
挂起 handler，等测试 `release()` 再 fulfill。

---

## 6. 验证测试本身有效（变异检查）—— 已做

照 argus 后端的做法：**测试要能抓到 bug**。对下面 4 处各改坏一次，确认对应用例变红，
再改回来。**已实测完成（2026-12-05）**：

| # | 改坏什么 | 实际位置（**与原方案写的不同**） | 预期变红 | 实测 |
| --- | --- | --- | --- | --- |
| M1 | delta 改成覆盖、不再追加 | `explore/page.tsx:364`（**不是** `consumeSse`——那是 SSE 分帧，`delta` 的累积在页面的事件处理里） | E1 | ✅ **E1 + E2 变红** |
| M2 | 忠实度面板不渲染 `unsupported` 列表 | `FaithfulnessPanel/index.tsx:239` | E3 | ✅ **只有 E3 变红** |
| M3 | 收到 `error` 不重置运行状态 | `explore/page.tsx:379`（**不是** `useRunSession`——`useRunSession` 只管连接，收尾在页面的事件处理里） | E5 | ✅ **只有 E5 变红** |
| M4 | 把 401 当成已登录 | `lib/auth/UserContext.tsx:61`（**不是** `AuthGuard`——守卫只读 `status`，判定 401 的地方在 `UserContext`） | A1 | ✅ **只有 A1 变红** |

### 6.1 实测的细节

**M1 变红了 E1 和 E2**（比预期多一条）。这是好事不是问题：E2（角标）断言的是
「角标渲染成可点的按钮」，而第一段正文里的 `[1]` 角标随覆盖一起没了——
**两条用例各自独立地抓到了同一个 bug**。

**M4 需要两个方向才能覆盖完整。** 方案只写了「把 401 当成已登录」（→ A1 红）。
本轮实测发现反方向也值得做：**把所有错误都归为未登录**（→ A3、A4 红）。
后者防的是「把 500/网络失败误判成未登录，把用户踢去走 OAuth」——
这正是 `UserContext` 注释里强调的那个风险。两个方向都做了：

| 变异方向 | 变红 | 说明 |
| --- | --- | --- |
| 401 归为已登录 | A1 | 守卫失效 |
| 500 / 网络失败也归为未登录 | A3、A4 | 误判「没登录」，把用户踢去 OAuth |

**每次变异都验证了「还原后仍绿」**，还原用 `git checkout`（那三个文件在
工作区是干净的，能精确还原）。

**四个变异点里没有一个被 `useRunSession` 或 `consumeSse` 覆盖到**——原方案
的这两处定位是错的。实际收尾逻辑（`setRunState('completed')`、`setStreamedText`）
全在 `explore/page.tsx` 的 `applyEventInner` 里，而 401 的判定在
`lib/auth/UserContext.tsx`。照原方案去改会**改不到正确的位置**，
变异检查就白做了。

本期不把它做成自动化变异 CI（后端那套 `mutation` job 是 Python 的）。以后前端用例多了再评估。

---

## 7. CI

在 `.github/workflows/ci.yml` 新增 job，环境和现有 `web` job 一致：

```yaml
  e2e:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: apps/web
    steps:
      - uses: actions/checkout@v5
      - uses: pnpm/action-setup@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 26
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm exec playwright install --with-deps chromium
      - run: pnpm test:e2e
        env:
          CI: true
      - uses: actions/upload-artifact@v5
        if: ${{ failure() }}
        with:
          name: playwright-report
          path: apps/web/playwright-report/
          retention-days: 14
```

- 官方模板用 `!cancelled()` 每次都上传；这里改成 `failure()` 才上传：绿的时候用不上报告，省 artifact 空间。
- 浏览器缓存不加。Playwright 官方 CI 文档的说法是，缓存恢复和直接下载差不多快，不推荐缓存。[未核实，实施时去 playwright.dev/docs/ci 确认原文]
- action 版本和现有 job 对齐：`ci.yml` 现用 `actions/checkout@v5`、`pnpm/action-setup@v5`、`actions/setup-node@v5`（官方模板是 v6，不跟着升，避免同一文件里版本不一致）。
- **已实测**：`CI=true` 走的是 `pnpm build && pnpm start --port 3100`（日志里能看到
  `.next/server/chunks/ssr/` 的路径，确认是生产构建），20 条用例全绿，10.5 秒。

`package.json` 脚本：

```json
"test:e2e": "playwright test",
"test:e2e:ui": "playwright test --ui",
"test:e2e:report": "playwright show-report"
```

另外 `lint` 脚本加了 `e2e`：`eslint app components lib e2e`——e2e 也是
TypeScript，得过同一条 lint 门禁。

---

## 8. 实施步骤（实施后的实际状态）

| 步 | 内容 | 状态 |
| --- | --- | --- |
| 1 | 装 `@playwright/test`（devDependency），加 config、脚本、gitignore | ✅ `@playwright/test@1.65.2`；config / 3 个脚本 / `.gitignore` 已加 |
| 2 | 写 `fixtures/`（mockApi、sse 编码、test 扩展）和 `data/research.ts` | ✅ `tsc --noEmit` 通过（fixture 类型对得上 `lib/api/sse.ts`） |
| 3 | auth 4 条 + navigation 9 条 | ✅ |
| 4 | explore 7 条 | ✅ **20 条全绿，连跑 8 轮无抖动** |
| 5 | 变异检查 4 处 | ✅ **已做**——4 处都变红，还原后仍绿；见 §6 |
| 6 | 加 CI job | ✅ `.github/workflows/ci.yml` 新增 `e2e` job |
| 7 | 文档：`docs/LOCAL-DEV.md` 加「怎么跑 e2e」一节 | ✅ §7 |

### 8.1 实施时踩到的三个坑（都已修）

**坑 1：Playwright 的 fixture 是惰性的，mock 会根本没注册。**

最初把网络 mock 挂在独立的 `api` fixture 上——只有用例在参数里解构了
`api`，那个 fixture 才会 setup。**没解构的用例就没有 mock**，
请求直接打到真的后端（连不上），页面显示「连不上服务端」，
**而且不报错**。症状与「后端挂了」一模一样。

改成覆盖 `page` fixture：`page` 一定会被 setup，mock 一定注册；
`api` fixture 只负责把那�� handler 表递给用例用。

**坑 2：dev 模式的路由是按需编译的，编译会冲掉正在进行的客户端导航。**

症状：点「通知中心」后 URL 不变（`/notifications?_rsc=…` 那个请求**确实发出去了**，
trace 里能看到），但导航没落地。偶发，约 1/3 的全量跑会中，只在并行时出现。

根因（trace 定位）：dev server 第一次访问某页时现场编译它，webpack 通过 HMR
发一条 `BUILDING` → 客户端 hot reloader 重建 bundle → 重建期间**正在进行的
客户端导航被冲掉**。

两个修法，都上了：
- `e2e/globalSetup.ts`：把每条路由先访问一遍，让编译**全部发生在测试开始之前**。
- `waitForHydration(page)`：等 React 水合完再点。没水合时点 `<Link>` 不会触发
  客户端导航（Next.js 的 `onClick` 处理器还没挂上）。

⚠️ **水合标志不是 `__next`**：Next 16 的 App Router 没有那个属性，也没有
`__NEXT_DATA__`（那是旧版 Pages Router 的）。可靠的是 DOM 节点上的
`__reactFiber$*` 属性。

**坑 3：Playwright 的就绪探测打的是 `webServer.url`，不是 `baseURL`。**

配置里原来写 `url: 'http://localhost:3100/'`——argus **没有 `/` 路由**
（那是设计稿主动去掉的一页），它回 404。而 Playwright 的 `isURLAvailable`
要求状态码 **< 404**，404 被判成「还没起来」，探测会一直重试直到超时。

探测改成打 `/login`（一个真实存在的路由）。

**提交拆分**（推送前先跟你对齐）：
- 第一个 commit：步骤 1–2（基础设施）
- 第二个 commit：步骤 3–4（用例）
- 第三个 commit：步骤 6（CI）

---

## 9. 风险与待核实

| 风险 | 处理 |
| --- | --- |
| Playwright 与 Next 16.3 / Node 26 的兼容性 | ✅ 已实测：`@playwright/test@1.65.2` + Node 26.13.1，`next dev --webpack` 起得来，页面 200 |
| `next build` 在 CI 上要多花几分钟 | e2e job 和其他 job 并行，不拖慢 lint 和类型检查 |
| 每页首屏的接口比预想的多 | ✅ 已处理：「未 mock 的请求直接失败」把漏掉的接口一个个暴露出来，补齐即可 |
| 文案改了导致定位器失效 | 用 `getByRole` + 可访问名称；名称本来就来自 i18n 文案，改文案时测试一起改，这算合理的耦合（用户看到的东西变了） |
| 后端改了 SSE 契约，前端没跟上 | e2e 发现不了：mock 是按前端类型写的。这一层由 `sse.ts` 与 `stream.py` 的对齐约定保证，另外可以考虑后端加契约测试（不在本期范围） |
| 沙箱里跑不了 | ⚠️ 本机实测：**绑定端口在沙箱里被拒**（`EPERM`），`pnpm test:e2e` 要在沙箱外跑 |
| 本地 Chromium 下载不下来 | ⚠️ 本机实测下载只有 ~1MB/s，且**被中断后会留下 stale 锁**（`~/Library/Caches/ms-playwright/__dirlock`），导致下次直接失败。`rm -rf` 那个锁再装即可（已实测装成功）。下载慢时可用 `PW_USE_SYSTEM_CHROME=1` 走系统装的 Chrome；CI 不受影响 |

---

## 10. 来源

- Playwright Best Practices：https://playwright.dev/docs/best-practices
- Playwright Setting up CI：https://playwright.dev/docs/ci-intro
- Next.js How to set up Playwright：https://nextjs.org/docs/app/guides/testing/playwright
- Vercel Chatbot Testing：https://chatbot.ai-sdk.dev/docs/customization/testing
- Playwright issue #44159（fulfill 不能流式返回 SSE）：https://github.com/microsoft/playwright/issues/44159
- Playwright issue #43373（官方变通：route.continue 转给本地 mock server）：https://github.com/microsoft/playwright/issues/43373
- google/adk-samples `web/e2e/helpers/mock-a2a.ts`（用 fixture 拼 SSE body 再 fulfill）
