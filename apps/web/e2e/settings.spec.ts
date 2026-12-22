import type { CredentialsUpdate, CredentialsV } from '../lib/api/settings'
import { json, mockKey } from './fixtures/mockApi'
import { expect, test } from './fixtures/test'

/**
 * 设置页的服务配置（`app/(dashboard)/settings`）。
 */

const CREDENTIALS = '/api/v1/settings/credentials'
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
