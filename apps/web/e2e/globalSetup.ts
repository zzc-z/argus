import type { FullConfig } from '@playwright/test'

/**
 * 全局 setup：把每条路由都先访问一遍。
 *
 * ## 为什么需要
 *
 * dev 模式下 Next.js 的路由是**按需编译**的：第一次访问某页时，dev server
 * 现场编译它，webpack 随即通过 HMR 发一条 `BUILDING`，客户端的 hot reloader
 * 开始重建 bundle。
 *
 * 重建期间**正在进行的客户端导航会被冲掉**。症状是：点了「通知中心」，
 * `/notifications?_rsc=…` 那个请求确实发出去了（trace 里能看到），但 URL
 * 停在 `/explore`——导航没落地。偶发，约 1/3 的全量跑会中，只在并行时出现。
 *
 * 这**不是产品 bug**，是 dev server 的按需编译与测试的点击撞在一起。
 *
 * ## 怎么解决
 *
 * 在这里把所有路由先访问一遍，让编译**全部发生在测试开始之前**。
 * `globalSetup` 排在 `webServer` 之后（webServer 是 plugin，plugin 的 setup
 * 先跑），所以这时候 server 已经起来了。
 *
 * CI 上跑的是生产构建（所有路由已预渲染），这一步是空转——但留着无害，
 * 而且本地用 `reuseExistingServer` 复用 dev server 时才真正起作用。
 */

/** 要预热的路由。用例会访问到的都列上。 */
const ROUTES = [
  '/explore',
  '/library',
  '/graph',
  '/overview',
  '/spaces',
  '/reports',
  '/settings',
  '/notifications',
  '/login',
]

/** 预热时用的浏览器 UA 不用管——dev server 只看路径。 */
export default async function globalSetup(config: FullConfig): Promise<void> {
  const baseURL = config.projects[0]?.use?.baseURL
  if (!baseURL) return

  // **串行**而不是 Promise.all：dev server 一次只编一个路由，并发请求会互相
  // 拖慢，而且第二个请求可能在第一个还在编时就进来了。
  const failures: string[] = []
  for (const route of ROUTES) {
    // oxlint-disable-next-line no-await-in-loop -- 必须串行：dev server 一次只编一个路由
    const response = await fetch(`${baseURL}${route}`)
    // 401/404 也算「编译过了」——我们要的是路由被编译，不是它返回 200。
    // 但 5xx 说明真的编译失败了，该报出来。
    if (response.status >= 500) failures.push(`${route} → ${response.status}`)
  }
  if (failures.length > 0) {
    throw new Error(`预热路由时 dev server 报错：${failures.join('、')}`)
  }
}
