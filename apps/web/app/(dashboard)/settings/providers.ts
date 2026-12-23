/**
 * 模型服务商的预设：地址和模型名示例（来自各家官方文档，2026-12-22 查）。
 *
 * 只是帮用户少填一个地址，不存库：当前是哪一家按地址反推，对不上就是「自定义」。
 * 示例名只用作占位文字，不自动填进框里——型号会下线，填进去就成了用户的配置。
 */

export type ProviderId =
  | 'anthropic'
  | 'deepseek'
  | 'kimi'
  | 'zhipu'
  | 'bailian'
  | 'minimax'
  | 'openrouter'
  | 'custom'

export interface Provider {
  id: ProviderId
  /** 空串 = 官方默认地址。自定义没有预设地址。 */
  url: string
  /** 复杂任务模型的示例名。 */
  complexExample: string
  /** 简单任务模型的示例名。没有就显示「跟随复杂任务模型」。 */
  simpleExample?: string
  /** 这一家没有 Claude 模型，模型名必须换掉。OpenRouter 和自定义地址可能有，不算。 */
  noClaude: boolean
}

export const OFFICIAL_URL = 'https://api.anthropic.com'

/** 百炼地址里要用户换成自己业务空间 ID 的部分。 */
export const WORKSPACE_PLACEHOLDER = '{WorkspaceId}'

const CUSTOM: Provider = { id: 'custom', url: '', complexExample: '', noClaude: false }

export const PROVIDERS: readonly Provider[] = [
  {
    id: 'anthropic',
    url: '',
    complexExample: 'claude-sonnet-5',
    simpleExample: 'claude-haiku-5-5',
    noClaude: false,
  },
  {
    id: 'deepseek',
    url: 'https://api.deepseek.com/anthropic',
    complexExample: 'deepseek-v4-pro',
    simpleExample: 'deepseek-flash',
    noClaude: true,
  },
  {
    id: 'kimi',
    url: 'https://api.moonshot.cn/anthropic',
    complexExample: 'kimi-k3.1-pro',
    noClaude: true,
  },
  {
    id: 'zhipu',
    url: 'https://open.bigmodel.cn/api/anthropic',
    complexExample: 'glm-5.3',
    noClaude: true,
  },
  {
    id: 'bailian',
    url: `https://${WORKSPACE_PLACEHOLDER}.cn-beijing.maas.aliyuncs.com/apps/anthropic`,
    complexExample: 'glm-5.3',
    noClaude: true,
  },
  {
    id: 'minimax',
    url: 'https://api.minimaxi.com/anthropic',
    complexExample: 'MiniMax-M4',
    noClaude: true,
  },
  {
    id: 'openrouter',
    url: 'https://openrouter.ai/api',
    complexExample: 'z-ai/glm-5.3',
    noClaude: false,
  },
  CUSTOM,
]

/** 业务空间 ID 每个用户不同，百炼只能按地址的结尾认。 */
const BAILIAN_SUFFIX = '.maas.aliyuncs.com/apps/anthropic'

function dropSuffix(text: string, suffix: string): string {
  return text.endsWith(suffix) ? text.slice(0, -suffix.length) : text
}

function dropTrailingSlashes(text: string): string {
  let end = text.length
  while (text[end - 1] === '/') end -= 1
  return text.slice(0, end)
}

/** 与后端 `_normalize_model_base_url` 同一口径：去掉结尾的斜杠、`/v1`、`/v1/messages`。 */
export function normalizeModelUrl(url: string): string {
  const base = dropTrailingSlashes(url.trim())
  const suffix = base.endsWith('/v1/messages') ? '/v1/messages' : '/v1'
  return dropTrailingSlashes(dropSuffix(base, suffix))
}

/** 按地址反推是哪一家。 */
export function providerOf(url: string): Provider {
  const normalized = normalizeModelUrl(url)
  const target = normalized === OFFICIAL_URL ? '' : normalized
  const known = PROVIDERS.find((provider) => provider !== CUSTOM && provider.url === target)
  if (known) return known
  const bailian = PROVIDERS.find((provider) => provider.id === 'bailian')
  return bailian && target.endsWith(BAILIAN_SUFFIX) ? bailian : CUSTOM
}

/** 与后端 `is_claude_model` 同一口径。 */
export function isClaudeModel(model: string): boolean {
  return model.toLowerCase().includes('claude')
}

/** 模型服务里不让保存的问题。 */
export type ModelIssue = 'workspaceId' | 'modelName'

/** 按填好的地址和复杂任务模型判断能不能保存。 */
export function findModelIssue(url: string, complexModel: string): ModelIssue | null {
  if (url.includes(WORKSPACE_PLACEHOLDER)) return 'workspaceId'
  const model = complexModel.trim()
  const provider = providerOf(url)
  // 不填就用部署默认的 Claude 名字，只有官方地址一定认得；自定义地址不知道是哪家，不拦。
  const needsName = provider.id !== 'anthropic' && provider !== CUSTOM
  if (needsName && (model === '' || (provider.noClaude && isClaudeModel(model)))) return 'modelName'
  return null
}
