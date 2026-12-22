import { error, mockKey } from './fixtures/mockApi'
import { expect, test, waitForHydration } from './fixtures/test'

/**
 * 页面导航与外壳。
 *
 * 侧边栏的四个入口（研究空间 / 知识图谱 / 资料库 / 概览）+ 账户菜单里的
 * 设置与通知中心。断言「URL 正确 + 页面内容可见 + 没有 page error」。
 *
 * **page error 也要断言**：路由改名后链接没更新、页面抛错只显示 error
 * boundary，这两种情况在「URL 对不对」上都看不出来，但用户看到的是白屏或
 * 错误页。
 *
 * 每个入口一条独立用例——不是合并成一条循环点完的用例：Playwright 的
 * 用例要互相隔离，一条用例里连点四页时，前一页留下的状态会渗进后一页
 * （例如某个组件的缓存让后一页不再发请求）。
 */

/** 侧边栏导航项：href + 该页上可辨识的文本。 */
const NAV: ReadonlyArray<{ href: string; label: string }> = [
  { href: '/spaces', label: '研究空间' },
  { href: '/graph', label: '知识图谱' },
  { href: '/library', label: '资料库' },
  { href: '/overview', label: '概览' },
]

for (const item of NAV) {
  test(`侧边栏「${item.label}」能打开`, async ({ page }) => {
    /** 页面自己抛的异常。没被捕获的会变成 pageerror。 */
    const pageErrors: string[] = []
    page.on('pageerror', (err) => pageErrors.push(err.message))

    await page.goto('/explore')
    await waitForHydration(page)
    await page.getByRole('link', { name: item.label, exact: true }).click()

    await expect(page).toHaveURL(new RegExp(`${item.href}$`))
    // 页面渲染出来的标志：工具栏标题或主标题。
    await expect(page.getByText(item.label, { exact: true }).first()).toBeVisible()
    expect(pageErrors).toEqual([])
  })
}

test('账户菜单能进设置', async ({ page }) => {
  await page.goto('/explore')
  await waitForHydration(page)

  await page.getByRole('button', { name: /用户菜单/ }).click()
  await page.getByRole('menuitem', { name: '设置' }).click()

  await expect(page).toHaveURL(/\/settings$/)
  await expect(page.getByText('设置', { exact: true }).first()).toBeVisible()
})

test('账户菜单能进通知中心', async ({ page }) => {
  await page.goto('/explore')
  await waitForHydration(page)

  await page.getByRole('button', { name: /用户菜单/ }).click()
  await page.getByRole('menuitem', { name: '通知中心' }).click()

  await expect(page).toHaveURL(/\/notifications$/)
})

test('研究记录页能从侧边栏「查找」进', async ({ page }) => {
  await page.goto('/explore')
  await waitForHydration(page)

  await page.getByRole('link', { name: '查找研究记录' }).click()

  await expect(page).toHaveURL(/\/reports$/)
  await expect(page.getByText('研究记录', { exact: true }).first()).toBeVisible()
})

test('首页 / 307 跳到 /explore', async ({ page }) => {
  // 必须是临时重定向：308 会被浏览器长期缓存，以后 / 放落地页时改不回来。
  const response = await page.request.get('/', { maxRedirects: 0 })
  expect(response.status()).toBe(307)
  expect(response.headers()['location']).toBe('/explore')
})

test('旧地址 /sources 308 跳到 /library', async ({ page }) => {
  // **不跟随重定向**地发请求——`page.goto` 会自动跟随，拿到的是最后一跳
  // 的 200，看不出中间那次是不是 308。
  const response = await page.request.get('/sources', { maxRedirects: 0 })
  // 永久重定向（308）：旧地址可能是别人分享出去的链接。
  expect(response.status()).toBe(308)
  expect(response.headers()['location']).toBe('/library')

  // 浏览器里跟过去，最终落在 /library。
  await page.goto('/sources')
  await expect(page).toHaveURL(/\/library$/)
})

test('未登录时守卫拦在所有页面前', async ({ page, api }) => {
  api.handlers[mockKey('GET', '/api/v1/me')] = error(401, '未登录')

  await page.goto('/library')

  await expect(page).toHaveURL(/\/login\?next=/)
})
