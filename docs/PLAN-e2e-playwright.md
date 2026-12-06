# 前端 e2e 决策记录（Playwright）

> 2026-12-05 实施完成。本文只记**代码里看不出来的理由和坑**；结构、用例、默认 mock、
> CI 配置以 `apps/web/e2e/`、`apps/web/playwright.config.ts`、`.github/workflows/ci.yml`
> 为准。怎么跑见 `docs/LOCAL-DEV.md` §7。

## 范围

- 只测行为，不测视觉（`AGENTS.md` 有这条）。设计稿还原仍然靠人工目测。
- **刻意不做**：视觉回归、跨浏览器、连真实后端的全链路、性能、a11y 自动扫描（axe，以后单独评估）。

## 决策与理由

| 决策 | 理由 |
| --- | --- |
| 在**网络层** mock（`page.route`），不启动 Python 后端 | 后端是独立服务，前端唯一的依赖面就是 HTTP + SSE 契约；数据请求全在浏览器里发出，浏览器层能拦住全部 |
| 匹配用 glob `**/api/v1/**`，不拼 `API_BASE` | 本地 `.env.local` 把地址设成 `127.0.0.1`，而测试进程不加载 `.env.local`，拼出来是 `localhost`，会一条都拦不到。请求路径才是契约，源不是 |
| OPTIONS 预检单独回 204 + 与真实后端一致的 CORS 头 | 预检走同一路径；头不对浏览器就不放行正式请求 |
| SSE 用 `route.fulfill` 一次返回整段帧 | argus 用 `fetch` 读流，不是 `EventSource`，没有自动重连问题；一次到达与分批到达走同一段解析代码。已实测 `encodeSse` 与后端 `encode_frame` 逐字节相同 |
| 「运行中」状态靠挂起 handler、测试放行后再 fulfill | `fulfill` 不能逐帧推送（Playwright #44159），但能让响应晚点到 |
| 逐帧时序**本期不做** | 要另起 mock server（#43373 的官方变通）；目前没有哪个 bug 要靠它发现 |
| fixture 的类型从 `lib/api/sse.ts` 导入 | 契约改了而 fixture 没改时，`tsc` 直接报错 |
| 未登记的请求回 599 并让用例失败 | 页面新加请求而 mock 没覆盖时宁可红，不要白屏还显示绿。实施时当场抓出了 `/healthz` 和 `/reports/{id}` |
| CI 对生产构建跑（`build` + `start`），本地复用 dev server | 按 Next 官方建议；本地改完马上能跑 |
| 只跑 Chromium；本地可用 `PW_USE_SYSTEM_CHROME=1` 走系统 Chrome | 个人项目没有跨浏览器需求；本机下载 Chromium 只有 ~1MB/s |
| 定位器用 `getByRole` + 可访问名称，不新增 `data-testid` | 取不到说明那里可访问性有缺口，该补 `aria-label` |
| 测试上下文固定 cookie `argus.locale=zh-CN`、`argus.theme=light` | 断言文案稳定；根 layout 读主题 cookie 出 `<html data-theme>` |
| 端口 3100 | 避开日常 dev 的 3000 |
| CI 报告只在失败时上传 | 绿的时候用不上，省 artifact 空间 |
| 不做自动化前端变异 CI | 后端 `mutation` job 是 Python 的；前端用例多了再评估 |

## 坑（都已修，改相关代码前先看）

1. **Playwright fixture 是惰性的**：mock 挂在独立 fixture 上时，没解构它的用例就没有 mock，
   请求打到真后端，页面显示「连不上服务端」**且不报错**。所以 mock 覆盖在 `page` fixture 上。
2. **dev 模式按需编译会冲掉客户端导航**：首次访问某页时 HMR 重建 bundle，正在进行的导航丢失，
   约 1/3 的并行全量跑会中。修法：`globalSetup.ts` 预热所有路由 + 点击前 `waitForHydration`。
   水合标志是 DOM 上的 `__reactFiber$*`，Next 16 App Router 没有 `__next` / `__NEXT_DATA__`。
3. **就绪探测打的是 `webServer.url`，不是 `baseURL`**：argus 没有 `/` 路由（404），而探测要求
   状态码 < 404，会一直重试到超时。所以探测打 `/login`。
4. **后端先发 `done` 再发 `faithfulness`**：两者之间前端显示「校验中」，mock 帧顺序必须照这个来。
5. **提问后 run id 写进 URL，前端会重连一次** `runs/:run_id/stream`：默认回 404 是安全的，
   `openStream` 对 404 静默忽略。
6. **正文断言不带 `[n]`**：角标渲染成文本为 `1` 的 `button`，fixture 另有无角标的 `BODY_TEXT`。
7. **用例要互相隔离**：侧边栏四页是四条独立用例，不能一条循环点完；`/me` 的 500 与网络失败
   分成两条，因为走 `UserContext.refresh` 的不同分支。

## 环境

- 沙箱里绑定端口被拒（`EPERM`），`pnpm test:e2e` 要在沙箱外跑。
- Chromium 下载被中断会留下 `~/Library/Caches/ms-playwright/__dirlock`，删掉再装。

## 变异检查（2026-12-05，已做）

4 处各改坏一次，对应用例都变红，还原后仍绿：

| 改坏什么 | 位置 | 变红 |
| --- | --- | --- |
| delta 改成覆盖 | `explore/page.tsx` 的 `applyEventInner` | E1、E2 |
| 忠实度面板不渲染 `unsupported` | `FaithfulnessPanel` | E3 |
| 收到 `error` 不重置运行状态 | `explore/page.tsx` 的 `applyEventInner` | E5 |
| 401 归为已登录 / 500 与网络失败归为未登录 | `lib/auth/UserContext.tsx` | A1 / A3、A4 |

收尾逻辑在页面的事件处理里，不在 `useRunSession` 或 `consumeSse`——以后做变异要改对位置。

## 已知缺口

- **后端改了 SSE 契约、前端没跟上时 e2e 发现不了**：mock 是按前端类型写的。这一层靠 `sse.ts` 与
  `stream.py` 的对齐约定，可以考虑后端加契约测试。

## 来源

- Playwright Best Practices：https://playwright.dev/docs/best-practices
- Playwright CI：https://playwright.dev/docs/ci-intro
- Next.js Playwright 指南：https://nextjs.org/docs/app/guides/testing/playwright
- Vercel Chatbot Testing：https://chatbot.ai-sdk.dev/docs/customization/testing
- Playwright #44159（fulfill 不能流式返回 SSE）、#43373（route.continue 转给本地 mock server）
