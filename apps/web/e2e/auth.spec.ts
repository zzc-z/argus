import { error, mockKey, networkFail } from './fixtures/mockApi'
import { expect, test } from './fixtures/test'

/**
 * 登录守卫（`app/(dashboard)/components/AuthGuard`）。
 *
 * 三种状态必须分开：**没登录**、**已登录**、**问不到**。
 * 只有 401 能证明「没登录」——网络失败、后端 500、发版重启都不能。
 * 把后两者当成未登录，会让全站用户被踢去走一遍 OAuth，而他们的 session
 * 明明还有效。
 */

const ME = '/api/v1/me'

test.describe('登录守卫', () => {
  test('未登录访问 /explore → 跳到登录页，看不到研究输入框', async ({ page, api }) => {
    api.handlers[mockKey('GET', ME)] = error(401, '未登录')

    await page.goto('/explore')

    // 守卫用 router.replace 跳到 /login?next=…
    await expect(page).toHaveURL(/\/login\?next=/)
    await expect(page.getByRole('heading', { name: '登录 Argus' })).toBeVisible()

    // 研究输入框不该存在——空态的那个是 textarea，标题是「想研究什么？」
    await expect(page.getByRole('heading', { name: '想研究什么？' })).toHaveCount(0)
  })

  test('已登录访问 /explore → 研究输入框可见', async ({ page }) => {
    await page.goto('/explore')

    await expect(page.getByRole('heading', { name: '想研究什么？' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: '研究问题' })).toBeVisible()
  })

  test('/me 返回 500 → 显示「连不上服务端」，不跳登录页也不白屏', async ({ page, api }) => {
    api.handlers[mockKey('GET', ME)] = error(500, '内部错误')

    await page.goto('/explore')

    // 「问不到」≠「没登录」：显示提示与重试按钮，而不是把人送去 OAuth
    //
    // 用 `.filter()` 限定：Next.js 的路由播报器（`__next-route-announcer__`）
    // 也带 `role="alert"`，不限定就会匹配到两个元素。
    await expect(page.getByRole('alert').filter({ hasText: '连不上服务端' })).toBeVisible()
    await expect(page.getByRole('button', { name: '重试' })).toBeVisible()
    await expect(page).toHaveURL(/\/explore/)
  })

  test('/me 网络失败 → 与 500 一样归为「问不到」，不跳登录页', async ({ page, api }) => {
    api.handlers[mockKey('GET', ME)] = networkFail()

    await page.goto('/explore')

    await expect(page.getByRole('alert').filter({ hasText: '连不上服务端' })).toBeVisible()
    await expect(page).toHaveURL(/\/explore/)
  })
})
