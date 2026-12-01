/**
 * 外部 URL 只放行 http: / https:。
 *
 * 来源 URL 来自联网搜索，不可信：`javascript:` / `data:` 放进 `<a href>` 点一下就执行。
 * 返回规范化后的 `href`；空串、非法 URL、其他协议返回 null——调用方拿到 null 就不渲染链接。
 */
export function safeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null
  } catch {
    return null
  }
}
