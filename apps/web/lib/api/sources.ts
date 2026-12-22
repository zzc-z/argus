/**
 * 资料 / 切片接口的前端镜像。
 *
 * 字段对齐后端 `apps/api/app/schemas/source.py` 的 `SourceResponse` 与
 * `ChunkResponse`——改了那边必须同步改这里。
 */

import { getApiTranslator } from '@/lib/i18n/translator'
import { API_BASE, ApiError, apiFetch, asNetworkError, detailText } from './client'

/** 资料类型。与后端 `SourceType`（`'pdf' | 'html' | 'text' | 'docx'`）一一对应。 */
export type SourceTypeV = 'pdf' | 'html' | 'text' | 'docx'

/**
 * 摄取状态。与后端 `SourceStatus` 一一对应（6 态）。
 *
 * ⚠️ 这是**存储态**，不是表格用的展示态（3 态）——两者的映射在
 * `sources/lib/sourceTypes.ts` 的 `toRowStatus`。
 */
export type SourceStatusV = 'pending' | 'parsing' | 'chunking' | 'embedding' | 'indexed' | 'failed'

/** 一份资料。与后端 `SourceResponse` 一一对应。 */
export interface SourceV {
  id: number
  title: string
  source_type: SourceTypeV
  status: SourceStatusV
  /** URL 建源时的原始地址；上传文件建源为 null。 */
  url: string | null
  /** `size_bytes` 为 null（URL 建源时后端没抓到 Content-Length）。 */
  size_bytes: number | null
  chunk_count: number
  /** 解析出的纯文本长度（`char_count`）。 */
  char_count: number
  /** 资料可信度评分 0–1。 */
  credibility_score: number
  /** 失败原因，仅 `status === 'failed'` 时非空。 */
  error_message: string | null
  created_at: string
  /** 被多少份报告引用过（按报告去重）。 */
  citation_count: number
  /**
   * 逻辑文档组 id。null = 不参与分组（公开来源、未归组资料）。
   *
   * 同一份资料的多个版本（改过的简历）共享同一个 group_id，
   * 组内至多一份 `is_active` 为 true——那份才是参与检索的**生效版本**。
   */
  group_id: number | null
  /** 组内版本号，从 1 起。 */
  version_no: number
  /**
   * 是否是组内生效版本。false = 归档的旧版（留档但不进默认检索）。
   *
   * 归档版本仍可手动切回生效——见 `activateSource`。
   */
  is_active: boolean
  /**
   * 摄取成功后是否自动接管生效位。
   *
   * false = 用户手动上传的新版本，**不会**自动接管——前端要提示用户
   * 「要不要设为生效版」，而不是等它悄悄换掉检索内容。
   *
   * 普通上传（`uploadSource`）都是 true。
   */
  auto_activate: boolean
  /**
   * 给人看的版本标记，如「第 2 版」。
   *
   * **空串 = 没有值得显示的版本信息**——不参与分组，或它是该组的第 1 版。
   * 第 1 版不标是因为每份上传的资料都自建一个组，标了会让表格每行都挂
   * 一个不携带信息的徽章。
   *
   * **由后端算好**：拼法要跟「什么算一组」保持一致，两处各拼一次
   * 必然漂移。
   */
  version_label: string
}

/** 资料列表响应。与后端 `SourceListResponse` 一一对应。 */
export interface SourceListV {
  items: SourceV[]
  total: number
}

/** 列出当前用户的全部资料。后端无分页参数，一次返回全部。 */
export function fetchSources(signal?: AbortSignal): Promise<SourceListV> {
  return apiFetch<SourceListV>('/api/v1/sources', { signal })
}

/** 删一份资料。返回 204。 */
export function deleteSource(sourceId: number): Promise<void> {
  return apiFetch<undefined>(`/api/v1/sources/${sourceId}`, { method: 'DELETE' })
}

/**
 * 把某份资料设为其所在组的**生效版本**。
 *
 * 同一份资料有多个版本时，默认只有生效版本参与本地检索与引用。
 * 用户可以在资料页手动切换——比如刚上传了一份旧版想拿它当准，
 * 或者想回退到之前那版。
 *
 * 成功后同组的其他版本自动转归档（留档但不进检索）。
 */
export function activateSource(sourceId: number, signal?: AbortSignal): Promise<SourceV> {
  return apiFetch<SourceV>(`/api/v1/sources/${sourceId}/activate`, {
    method: 'PATCH',
    ...(signal ? { signal } : {}),
  })
}

/** 一个版本。资料库行展开时列出的版本清单。 */
export interface SourceVersionV {
  id: number
  title: string
  source_type: string
  status: string
  version_no: number
  /** 展示标记（如「第 2 版」）。空串 = 不标。 */
  version_label: string
  /** 是否是组内生效版本。 */
  is_active: boolean
  /**
   * 摄取成功后是否自动接管生效位。
   *
   * false = 用户手动上传的新版本，**不会**自动接管——前端要提示用户
   * 「要不要设为生效版」。
   */
  auto_activate: boolean
  chunk_count: number
  created_at: string
}

/** 列出这份资料的全部版本。未归组的资料只返回它自己。 */
export function fetchSourceVersions(
  sourceId: number,
  signal?: AbortSignal,
): Promise<{ items: SourceVersionV[] }> {
  return apiFetch<{ items: SourceVersionV[] }>(
    `/api/v1/sources/${sourceId}/versions`,
    signal ? { signal } : undefined,
  )
}

/**
 * 上传这份资料的新版本。
 *
 * 新版本归入**同一个组**、版本号 +1、**不自动生效**——用户要手动点
 * 「设为生效版」。自动顶掉生效版的话，用户上传的可能是还没改完的一版，
 * 那他正在检索的资料就换成了新内容。
 */
export function uploadSourceVersion(
  sourceId: number,
  file: File,
  signal?: AbortSignal,
): Promise<SourceV> {
  const form = new FormData()
  form.append('file', file)
  // 用裸 fetch 而不是 apiFetch：**不设 `Content-Type`**，让浏览器自己带
  // 带 boundary 的那个 `multipart/form-data`。手写这个头会让 boundary 丢掉，
  // 服务端解析不出 file → 422。
  //
  // （`apiFetch` 现在也会跳过 FormData 不加 JSON 头，所以它**也能用**；
  // 这里保持裸 fetch 是为了让「不设 Content-Type」这件事一眼看得见。）
  return fetch(`${API_BASE}/api/v1/sources/${sourceId}/versions`, {
    method: 'POST',
    credentials: 'include',
    body: form,
    ...(signal ? { signal } : {}),
  }).catch(asNetworkError).then(async (res) => {
    if (!res.ok) {
      throw new ApiError(res.status, await detailOf(res))
    }
    return (await res.json()) as SourceV
  })
}

/** 引用了这份资料的某一篇研究。 */
export interface SourceCitationV {
  report_id: number
  /** 报告的**原始提问**，不是显示用的标题。 */
  question: string
  /**
   * 用户给这份报告起的名字。null = 没改过。
   *
   * 显示用哪个由界面决定：`title ?? question`。
   */
  title: string | null
  /** 被引用的 PDF 页码，去重升序。空数组 = 引用来自非 PDF。 */
  pages: number[]
  /** 这份资料在这篇研究里被引了几次（按切片数）。 */
  cite_count: number
}

/** 列出引用了这份资料的研究。 */
export function fetchSourceCitations(
  sourceId: number,
  signal?: AbortSignal,
): Promise<{ items: SourceCitationV[] }> {
  return apiFetch<{ items: SourceCitationV[] }>(
    `/api/v1/sources/${sourceId}/citations`,
    signal ? { signal } : undefined,
  )
}

/**
 * 从错误响应体里取 `detail`。422 时它是**数组**（字段级校验），拼成人话。
 *
 * 数组形态的处理复用 `client.ts` 的 `detailText`——两处各写一遍的话，
 * 漏一处就会出现「有的接口报错能读、有的显示 `[object Object]`」。
 */
async function detailOf(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { detail?: string | { msg?: string }[] }
    return detailText(body.detail) ?? getApiTranslator()('client.requestFailed', { status: res.status })
  } catch {
    // 响应体不是 JSON（网关的 HTML 错误页），走下面的兜底文案
    return getApiTranslator()('client.requestFailed', { status: res.status })
  }
}

/**
 * 上传一个文件建源。
 *
 * 用裸 `fetch` 而不是 `apiFetch`：这里必须让浏览器自己带 boundary 的
 * `multipart/form-data`。手写 `Content-Type` 反而会让 boundary 丢掉，
 * 服务端解析失败。
 *
 * （`apiFetch` 现在也会跳过 FormData 不加 JSON 头，所以它**也能用**；
 * 这里保持裸 fetch 是为了让「不设 Content-Type」这件事一眼看得见。）
 *
 * 立刻返回 201 + `status: "pending"`——摄取是后台任务，前端要拿 `id`
 * 去轮询 `fetchSource`，不能等它跑完。
 */
export async function uploadSource(file: File, signal?: AbortSignal): Promise<SourceV> {
  const form = new FormData()
  form.append('file', file)
  const res = await fetch(`${API_BASE}/api/v1/sources`, {
    method: 'POST',
    credentials: 'include',
    body: form,
    ...(signal ? { signal } : {}),
  }).catch(asNetworkError)
  if (!res.ok) {
    throw new ApiError(res.status, await detailOf(res))
  }
  return (await res.json()) as SourceV
}

/**
 * URL 建源。**`title` 是必填**（后端 `SourceCreate.title` 有 min_length=1），
 * 所以 UI 必须能提供——add-sources 页从 URL 末段推导并允许改。
 */
export function createSourceFromUrl(
  body: { title: string; url: string; source_type: SourceTypeV },
  signal?: AbortSignal,
): Promise<SourceV> {
  return apiFetch<SourceV>('/api/v1/sources/url', {
    method: 'POST',
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  })
}

/** 查单份资料的状态。**摄取进度轮询用的就是它**（后端 docstring 明写）。 */
export function fetchSource(sourceId: number, signal?: AbortSignal): Promise<SourceV> {
  return apiFetch<SourceV>(`/api/v1/sources/${sourceId}`, { signal })
}

/** 切片详情。与后端 `ChunkResponse` 一一对应。 */
export interface Chunk {
  id: number
  /** 该片在这份资料里的序号，0 起。 */
  chunk_index: number
  content: string
  /**
   * 页序（1 起）；null = 没有分页概念的资料（网页）。
   *
   * 纯文本**也可能有值**：parser 按 `\f`（换页符）切段并从 1 编号。
   * 所以它不是「PDF 专属字段」，而是「原文里第几段」。
   */
  page: number | null
  /** 切片在原始文本里的字符区间 [start, end)。 */
  start_offset: number
  end_offset: number
}

/**
 * 资料切片的进程内缓存。sourceId → 该资料的全量切片。
 *
 * ## 为什么需要它
 *
 * 后端没有「按 chunk_id 取单片」的端点，只能拉全量再在前端筛。一份资料
 * 的切片数与文件大小成正比（CHUNK_SIZE=512 字符），单次响应可达上百 MB。
 * 同一份报告里点 3 个角标 = 3 次全量往返，且每次都要在主线程 `res.json()`
 * 解析一遍。缓存把这个降到 1 次。
 *
 * ## 什么时候必须清
 *
 * **登出。** logout 走的是 `router.push` 客户端导航，不重载模块，
 * 模块级 Map 原样存活——上一个用户的私有资料全文会留在 JS 堆里，
 * 而下一次命中缓存连一次带鉴权的请求都不发，「资料已删除」也感知不到。
 * argus 的整个前提就是「私有资料」，所以登出时清是硬要求，不是优化。
 *
 * ## 什么时候可以不清
 *
 * 重新提问时清（见 `clearChunkCache` 的调用点）：资料被重传后 chunk_id 会
 * 变，但缓存里存的是旧 id，`find` 返回 undefined，落到「该切片已不存在」
 * 的错误分支——这是对的，报告里的引用确实已经失效。
 *
 * ## 内存上界
 *
 * **没有上界，这是已知的取舍。** 上限内的一个 50MB `.txt` 能切出十万多片，
 * parsed 后常驻百 MB 级；多份资料叠加更糟，移动端 Safari 上足以让标签页 OOM。
 * 根治要补 `GET /sources/{id}/chunks/{chunk_id}`（后端路由改动）。
 * 在那之前，至少该按累计字符数截断——但那会让缓存行为变得不可预测
 * （用户不知道自己的引用还准不准），所以先不做，等有真实 OOM 反馈再说。
 */
const chunkCache = new Map<number, Chunk[]>()

/**
 * 列出某份资料的全部切片（带缓存）。
 *
 * 先补全量再筛是后端缺单片端点下的次优解。真要根治要补
 * `GET /sources/{id}/chunks/{chunk_id}`，那需要动后端路由。
 */
export async function fetchChunks(sourceId: number, signal?: AbortSignal): Promise<Chunk[]> {
  const cached = chunkCache.get(sourceId)
  if (cached) return cached

  const chunks = await (inflightChunks.get(sourceId) ?? startChunksRequest(sourceId))
  // 共享请求不带 signal（见 startChunksRequest）：调用方 abort 后，等请求结束再以
  // AbortError 拒绝，与原先「abort 即抛」的调用约定一致
  signal?.throwIfAborted()
  return chunks
}

/**
 * 进行中的全量切片请求。sourceId → 那次请求的 Promise。
 *
 * 缓存只在响应回来后才有；响应回来之前同一份资料被再要一次（预览抽屉与引用角标
 * 同时点开），就会并发发出两次可达百 MB 的全量请求。这里让后来者复用同一个请求，
 * 结束（成功或失败）后移除，失败的请求不会被缓住。
 */
const inflightChunks = new Map<number, Promise<Chunk[]>>()

/**
 * 发起共享请求。**不带调用方的 signal**：请求被多个调用方共用，
 * 某一方卸载时 abort 会连累其他等待者；请求照常跑完并写入缓存，不白费。
 * 代价：调用方 abort 后网络请求不会被取消。
 */
function startChunksRequest(sourceId: number): Promise<Chunk[]> {
  const request: Promise<Chunk[]> = apiFetch<Chunk[]>(`/api/v1/sources/${sourceId}/chunks`)
    .then((chunks) => {
      // 请求期间缓存被清过（登出 / 重新提问）就不能再写：那是上一位用户的数据
      if (inflightChunks.get(sourceId) === request) chunkCache.set(sourceId, chunks)
      return chunks
    })
    .finally(() => {
      if (inflightChunks.get(sourceId) === request) inflightChunks.delete(sourceId)
    })
  inflightChunks.set(sourceId, request)
  return request
}

/** 提问开始时清缓存——上一轮的资料可能已被重摄取。 */
export function clearChunkCache(): void {
  chunkCache.clear()
  inflightChunks.clear()
}
