import type { CredentialsTestV, CredentialsUpdate, CredentialsV } from '../lib/api/settings'
import { error, json, mockKey } from './fixtures/mockApi'
import { expect, test } from './fixtures/test'

/**
 * 设置页的服务配置（`app/(dashboard)/settings`）。
 */

const CREDENTIALS = '/api/v1/settings/credentials'
const TEST = '/api/v1/settings/credentials/test'
const OWN = { configured: true, source: 'user' } as const
const NONE = { configured: false, source: 'none' } as const

/** 用户配好了模型服务（非 Claude），联网搜索还没配。 */
const SAVED: CredentialsV = {
  anthropic_api_key: OWN,
  anthropic_base_url: OWN,
  tavily_api_key: NONE,
  firecrawl_api_key: NONE,
  embedding_api_key: OWN,
  embedding_base_url: OWN,
  anthropic_api_key_value: 'e2e-model-key',
  anthropic_base_url_value: 'https://model.example.com',
  tavily_api_key_value: null,
  firecrawl_api_key_value: null,
  embedding_api_key_value: 'e2e-embedding-key',
  embedding_base_url_value: 'https://embedding.example.com',
  user_anthropic_base_url: 'https://model.example.com',
  user_embedding_base_url: 'https://embedding.example.com',
  user_tavily_base_url: null,
  user_firecrawl_base_url: null,
  anthropic_complex_model: 'glm-big',
  anthropic_default_model: 'glm-small',
  anthropic_critic_model: 'glm-big',
  embedding_model: 'text-embedding-3-small',
  critic_equals_writer: true,
  masked_key_fields: [],
}

test('引用核对模型：能选、能输入，跟随时写明跟的是哪个', async ({ page, api }) => {
  api.handlers[mockKey('GET', CREDENTIALS)] = json(SAVED)
  await page.goto('/settings')

  const input = page.getByRole('textbox', { name: '引用核对模型' })
  const picker = page.getByRole('combobox', { name: '选择引用核对模型' })
  // 跟随时框是空的，占位要说出实际用的模型——不然像没填上。
  await expect(input).toHaveValue('')
  await expect(input).toHaveAttribute('placeholder', '跟随复杂任务模型（glm-big）')

  // 可选的是本页填过的名字。
  await expect(picker.locator('option')).toHaveText([
    '跟随复杂任务模型（glm-big）',
    'glm-big',
    'glm-small',
  ])
  await picker.selectOption('glm-small')
  await expect(input).toHaveValue('glm-small')

  await input.fill('glm-other')
  await expect(input).toHaveValue('glm-other')

  // 选回「跟随」等于没改，保存条收起。
  await picker.selectOption({ index: 0 })
  await expect(input).toHaveValue('')
  await expect(page.getByRole('button', { name: '保存更改' })).toBeHidden()
})

test('联网搜索：Tavily 与 Firecrawl 都能填密钥和地址，只提交改过的', async ({ page, api }) => {
  api.handlers[mockKey('GET', CREDENTIALS)] = json(SAVED)
  api.handlers[mockKey('PUT', CREDENTIALS)] = json(SAVED)
  await page.goto('/settings')

  await expect(page.getByLabel('Tavily 密钥')).toBeVisible()
  await expect(page.getByLabel('Tavily 地址')).toBeVisible()
  await page.getByLabel('Firecrawl 密钥').fill('e2e-search-key')
  await page.getByLabel('Firecrawl 地址').fill('https://search.example.com')

  const pending = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith(CREDENTIALS))
  await page.getByRole('button', { name: '保存更改' }).click()
  const expected: CredentialsUpdate = {
    firecrawl_api_key: 'e2e-search-key',
    firecrawl_base_url: 'https://search.example.com',
  }
  const request = await pending
  expect(request.postDataJSON()).toEqual(expected)
})

test('只配了 Firecrawl 也算联网搜索可用', async ({ page, api }) => {
  api.handlers[mockKey('GET', CREDENTIALS)] = json({
    ...SAVED,
    firecrawl_api_key: OWN,
    firecrawl_api_key_value: 'e2e-search-key',
  })
  await page.goto('/settings')
  await expect(page.getByRole('link', { name: /联网搜索/ })).toContainText('使用你的密钥')
  await expect(page.getByText('还没有可用的密钥')).toBeHidden()
})

/** 用户用的是官方 Claude，简单任务模型是部署默认的名字。 */
const ON_CLAUDE: CredentialsV = {
  ...SAVED,
  anthropic_base_url_value: null,
  user_anthropic_base_url: null,
  anthropic_complex_model: 'claude-sonnet-5',
  anthropic_default_model: 'claude-haiku-5-5',
  anthropic_critic_model: 'claude-sonnet-5',
}

test('换服务商：填好地址，没填模型名不让保存，填好后只提交该提交的', async ({ page, api }) => {
  api.handlers[mockKey('GET', CREDENTIALS)] = json(ON_CLAUDE)
  api.handlers[mockKey('PUT', CREDENTIALS)] = json(ON_CLAUDE)
  const puts: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'PUT') puts.push(r.url())
  })
  await page.goto('/settings')
  await expect(page.getByRole('radio', { name: 'Anthropic' })).toBeChecked()
  await expect(page.getByLabel('简单任务模型', { exact: true })).toHaveValue('claude-haiku-5-5')

  await page.getByText('DeepSeek', { exact: true }).click()
  await expect(page.getByRole('radio', { name: 'DeepSeek' })).toBeChecked()
  await expect(page.locator('#model-url')).toHaveValue('https://api.deepseek.com/anthropic')
  await expect(
    page.getByText('实际请求 https://api.deepseek.com/anthropic/v1/messages'),
  ).toBeVisible()
  await expect(page.getByText('地址变了，请换成新服务商的密钥')).toBeVisible()

  // 复杂任务模型还是 Claude 的名字：点保存不发请求，焦点带到那个框。
  const complex = page.locator('#m-complex')
  await page.getByRole('button', { name: '保存更改' }).click()
  await expect(complex).toBeFocused()
  await expect(complex).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByText('还不能保存：要填这家的模型名')).toBeVisible()
  await complex.fill('')
  await expect(complex).toHaveAttribute('placeholder', '例如 deepseek-v4-pro')
  await expect(complex).toHaveAttribute('aria-invalid', 'true')
  expect(puts).toEqual([])

  // 简单任务模型留着 Claude 的名字会让拆解失败，改成跟随。
  await complex.fill('deepseek-v4-pro')
  await expect(page.locator('#m-simple')).toHaveValue('')
  await expect(page.locator('#m-simple')).toHaveAttribute(
    'placeholder',
    '跟随复杂任务模型（deepseek-v4-pro）',
  )
  await page.locator('#k-model').fill('e2e-new-key')
  await expect(page.getByText('地址变了，请换成新服务商的密钥')).toBeHidden()

  const pending = page.waitForRequest((r) => r.method() === 'PUT')
  await page.getByRole('button', { name: '保存更改' }).click()
  const expected: CredentialsUpdate = {
    anthropic_api_key: 'e2e-new-key',
    anthropic_base_url: 'https://api.deepseek.com/anthropic',
    anthropic_complex_model: 'deepseek-v4-pro',
    anthropic_default_model: null,
    anthropic_critic_model: null,
  }
  const request = await pending
  expect(request.postDataJSON()).toEqual(expected)
})

test('百炼的地址要换掉业务空间 ID 才能保存', async ({ page, api }) => {
  api.handlers[mockKey('GET', CREDENTIALS)] = json(SAVED)
  await page.goto('/settings')
  await page.getByText('百炼', { exact: true }).click()

  const url = page.locator('#model-url')
  await page.getByRole('button', { name: '保存更改' }).click()
  await expect(url).toBeFocused()
  await expect(url).toHaveAttribute('aria-invalid', 'true')

  await url.fill('https://ws-1.cn-beijing.maas.aliyuncs.com/apps/anthropic/v1/')
  await expect(page.getByRole('radio', { name: '百炼' })).toBeChecked()
  await expect(url).toHaveAttribute('aria-invalid', 'false')
  // 原来那家的模型名已清空：填上这家的才算完。三处 = 地址、复杂任务模型、简单任务模型。
  await page.locator('#m-complex').fill('glm-5.3')
  await expect(page.getByText('有 3 处改动未保存')).toBeVisible()
})

test('显示「跟随」的模型：换复杂任务模型时真的跟着换', async ({ page, api }) => {
  // 三个名字都明着存成同一个，页面上后两个显示「跟随」。
  const same: CredentialsV = { ...SAVED, anthropic_default_model: 'glm-big' }
  api.handlers[mockKey('GET', CREDENTIALS)] = json(same)
  api.handlers[mockKey('PUT', CREDENTIALS)] = json(same)
  await page.goto('/settings')
  await page.locator('#m-complex').fill('glm-new')
  await expect(page.locator('#m-simple')).toHaveAttribute(
    'placeholder',
    '跟随复杂任务模型（glm-new）',
  )

  const pending = page.waitForRequest((r) => r.method() === 'PUT')
  await page.getByRole('button', { name: '保存更改' }).click()
  const request = await pending
  expect(request.postDataJSON()).toEqual({
    anthropic_complex_model: 'glm-new',
    anthropic_default_model: null,
    anthropic_critic_model: null,
  })
})

test('明着填了别的名字的模型，换复杂任务模型时不动它', async ({ page, api }) => {
  api.handlers[mockKey('GET', CREDENTIALS)] = json({
    ...SAVED,
    anthropic_critic_model: 'glm-judge',
  })
  api.handlers[mockKey('PUT', CREDENTIALS)] = json(SAVED)
  await page.goto('/settings')
  await page.locator('#m-complex').fill('glm-new')

  const pending = page.waitForRequest((r) => r.method() === 'PUT')
  await page.getByRole('button', { name: '保存更改' }).click()
  const request = await pending
  expect(request.postDataJSON()).toEqual({ anthropic_complex_model: 'glm-new' })
})

test('从一家换到另一家：旧模型名清空，填了新的才能保存；换回来就恢复', async ({ page, api }) => {
  const onDeepSeek: CredentialsV = {
    ...SAVED,
    anthropic_base_url_value: 'https://api.deepseek.com/anthropic',
    user_anthropic_base_url: 'https://api.deepseek.com/anthropic',
    anthropic_complex_model: 'deepseek-v4-pro',
    anthropic_default_model: 'deepseek-flash',
    anthropic_critic_model: 'deepseek-flash',
  }
  api.handlers[mockKey('GET', CREDENTIALS)] = json(onDeepSeek)
  api.handlers[mockKey('PUT', CREDENTIALS)] = json(onDeepSeek)
  const puts: unknown[] = []
  page.on('request', (r) => {
    if (r.method() === 'PUT') puts.push(r.postDataJSON())
  })
  await page.goto('/settings')
  const complex = page.locator('#m-complex')
  const save = page.getByRole('button', { name: '保存更改' })

  const expectBlocked = async (provider: string) => {
    await page.getByText(provider, { exact: true }).click()
    await expect(complex).toHaveValue('')
    await expect(page.locator('#m-simple')).toHaveValue('')
    await expect(page.locator('#m-critic')).toHaveValue('')
    await save.click()
    await expect(complex).toBeFocused()
    await expect(complex).toHaveAttribute('aria-invalid', 'true')
  }
  await expectBlocked('Kimi')
  await expectBlocked('OpenRouter')
  expect(puts).toEqual([])

  await page.getByText('DeepSeek', { exact: true }).click()
  await expect(complex).toHaveValue('deepseek-v4-pro')
  await expect(page.locator('#m-simple')).toHaveValue('deepseek-flash')
  await expect(save).toBeHidden()

  // 换回官方 Claude：不填就用默认的 Claude 模型，不拦。
  await page.getByText('Anthropic', { exact: true }).first().click()
  await expect(complex).toHaveValue('')
  await save.click()
  await expect(page.getByText('配置已保存')).toBeVisible()
  expect(puts).toEqual([
    {
      anthropic_base_url: null,
      anthropic_complex_model: null,
      anthropic_default_model: null,
      anthropic_critic_model: null,
    },
  ])
})

test('自定义地址和 OpenRouter 可以用 Claude 模型，不拦', async ({ page, api }) => {
  api.handlers[mockKey('GET', CREDENTIALS)] = json(ON_CLAUDE)
  await page.goto('/settings')
  await page.getByText('OpenRouter', { exact: true }).click()
  await expect(page.getByText('有 1 处改动未保存')).toBeVisible()
  await expect(page.locator('#m-simple')).toHaveValue('claude-haiku-5-5')

  await page.getByText('自定义', { exact: true }).click()
  await expect(page.getByRole('radio', { name: '自定义' })).toBeChecked()
  await expect(page.locator('#model-url')).toBeFocused()
  await page.locator('#model-url').fill('https://relay.example.com')
  await expect(page.getByRole('radio', { name: '自定义' })).toBeChecked()
  await expect(page.getByText('有 1 处改动未保存')).toBeVisible()
})

test('旧的模型配置有问题时，不拦联网搜索的保存', async ({ page, api }) => {
  api.handlers[mockKey('GET', CREDENTIALS)] = json({
    ...ON_CLAUDE,
    anthropic_base_url_value: 'https://api.deepseek.com/anthropic',
  })
  api.handlers[mockKey('PUT', CREDENTIALS)] = json(ON_CLAUDE)
  await page.goto('/settings')
  await page.getByLabel('Tavily 密钥').fill('e2e-search-key')

  const pending = page.waitForRequest((r) => r.method() === 'PUT')
  await page.getByRole('button', { name: '保存更改' }).click()
  const request = await pending
  expect(request.postDataJSON()).toEqual({ tavily_api_key: 'e2e-search-key' })
})

test('测试连接：逐个模型显示结果，有改动时要先保存，改完旧结果不再显示', async ({
  page,
  api,
}) => {
  const checks: CredentialsTestV = {
    request_url: 'https://model.example.com/v1/messages',
    results: [
      {
        role: 'complex',
        model: 'glm-big',
        ok: true,
        supports_tools: true,
        latency_ms: 2440,
        error_code: null,
        message: null,
      },
      {
        role: 'default',
        model: 'glm-small',
        ok: false,
        supports_tools: null,
        latency_ms: 310,
        error_code: 'llm_model_not_found',
        message: '找不到这个模型',
      },
    ],
  }
  api.handlers[mockKey('GET', CREDENTIALS)] = json(SAVED)
  api.handlers[mockKey('PUT', CREDENTIALS)] = json(SAVED)
  api.handlers[mockKey('POST', TEST)] = json(checks)
  await page.goto('/settings')

  const button = page.getByRole('button', { name: '测试连接' })
  const rows = page.getByRole('list', { name: '测试结果' }).getByRole('listitem')
  await button.click()
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('能用，支持工具调用')
  await expect(rows.nth(0)).toContainText('2.4 秒')
  await expect(rows.nth(1)).toContainText('简单任务')
  await expect(rows.nth(1)).toContainText('找不到这个模型')
  await expect(rows.nth(1)).not.toContainText('能用')
  // 结果列表不在播报区里，状态行要说出结论，读屏的人才听得到。
  await expect(page.locator('output#connection-status')).toHaveText(
    '测试完成：2 个模型里有 1 个有问题',
  )

  await page.locator('#m-simple').fill('glm-other')
  await expect(rows).toHaveCount(0)
  await expect(page.getByText('有未保存的改动，先保存再测试')).toBeVisible()
  let posts = 0
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith(TEST)) posts += 1
  })
  // 按钮标了 aria-disabled，Playwright 不肯点；键盘仍能触发，正好验证触发了也不发请求。
  await button.press('Enter')
  await page.getByRole('button', { name: '保存更改' }).click()
  await expect(page.getByText('配置已保存')).toBeVisible()
  // 保存过了，上一份配置的结果不能再冒出来。
  await expect(rows).toHaveCount(0)
  expect(posts).toBe(0)
  await button.click()
  await expect(rows).toHaveCount(2)
})

test('测试连接：能连上但不会调用工具，算有问题；接口拒绝时说出原因', async ({ page, api }) => {
  api.handlers[mockKey('GET', CREDENTIALS)] = json(SAVED)
  api.handlers[mockKey('POST', TEST)] = json({
    request_url: 'https://model.example.com/v1/messages',
    results: [
      {
        role: 'complex',
        model: 'glm-big',
        ok: true,
        supports_tools: false,
        latency_ms: 900,
        error_code: null,
        message: '没有调用工具，研究时查不了资料',
      },
    ],
  } satisfies CredentialsTestV)
  await page.goto('/settings')
  const button = page.getByRole('button', { name: '测试连接' })
  await button.click()
  const reason = page.getByText('没有调用工具，研究时查不了资料')
  await expect(reason).toBeVisible()
  await expect(reason).toHaveClass(/text-caution/)

  api.handlers[mockKey('POST', TEST)] = error(400, '先填自己的 API 密钥并保存，再测试连接')
  await button.click()
  await expect(page.getByRole('alert').filter({ hasText: '先填自己的 API 密钥' })).toBeVisible()
  await expect(reason).toBeHidden()
})
