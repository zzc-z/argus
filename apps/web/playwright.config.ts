import { defineConfig, devices } from '@playwright/test'

/**
 * 前端 e2e（Playwright）的配置。
 *
 * 方案见 `docs/PLAN-e2e-playwright.md`。
 *
 * ## 只跑 Chromium
 *
 * argus 是个人项目，没有跨浏览器需求。官方 CI 文档也建议只装要用的浏览器——
 * 每个浏览器都要单独下载（~150MB），装三个就是三倍 CI 时间。
 */
/** 避开日常 dev 的 3000，CI 与本地都不撞端口。 */
const PORT = 3100

/** CI 上跑生产构建，本地复用已开着的 dev server。 */
const isCI = !!process.env.CI

/**
 * 本地可以用系统装的 Chrome 代替下载的 Chromium。
 *
 * `PW_USE_SYSTEM_CHROME=1` 时走 `channel: 'chrome'`——用 `/Applications` 里
 * 的 Google Chrome，不下载 ~200MB 的 Chromium。本机实测下载 Chromium 只有
 * ~30KB/s（且会中断重下），而系统里已经装了 Chrome。
 *
 * CI 不用这条：runner 上没有 Chrome，且 CI 本来就会装 Chromium。
 */
const useSystemChrome = process.env.PW_USE_SYSTEM_CHROME === '1'

export default defineConfig({
  testDir: './e2e',
  // 预热所有路由：dev 模式的路由是按需编译的，边跑边编会让 hot reloader
  // 冲掉正在进行的客户端导航（表现为「点了链接但 URL 没变」，偶发）。
  // 见 e2e/globalSetup.ts。
  globalSetup: './e2e/globalSetup.ts',
  fullyParallel: true,
  // CI 上禁止遗留的 test.only——它会静默让整批用例只跑一条。
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  workers: isCI ? 1 : undefined,
  // 超时写在配置里而不是 CI job 的 timeout-minutes：这样超时后报告仍会生成。
  globalTimeout: 10 * 60 * 1000,
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    // 首次重试时录 trace。CI 失败看 trace，不看视频和截图。
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(useSystemChrome ? { channel: 'chrome' } : {}),
      },
    },
  ],
  webServer: {
    // 本地：`next dev --webpack`（`package.json` 的 dev 脚本已带 `--webpack`，
    // Turbopack 下 next/font/google 会让页面 500，见 docs/LOCAL-DEV.md §1.1）。
    // CI：`build` + `start`，对生产构建测——更接近真实运行。
    command: isCI ? `pnpm build && pnpm start --port ${PORT}` : `pnpm dev --port ${PORT}`,
    /**
     * 就绪探测打的是**这个 url**，不是 baseURL。
     *
     * ⚠️ 不能写 `http://localhost:3100/`：argus **没有 `/` 路由**（那是设计稿
     * 主动去掉的一页，见 CLAUDE.md 的「改版后 /dashboard 无入口」），
     * 它回 404。而 Playwright 的 `isURLAvailable` 要求状态码 **< 404**，
     * 404 会被判成「还没起来」——探测会一直重试直到超时。
     *
     * 所以探测打 `/login`（一个真实存在的路由，见 `app/(auth)/login/`）。
     */
    url: `http://localhost:${PORT}/login`,
    // 本地复用已经开着的 server（改完代码直接跑，不用每次重启）。
    reuseExistingServer: !isCI,
    timeout: 180 * 1000,
  },
})
