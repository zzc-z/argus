import { permanentRedirect } from 'next/navigation'

/**
 * `/sources` 已改名为 `/library`（改版决策 1）。
 *
 * 永久重定向（308）——旧地址可能是别人分享出去的链接，改名要留住它们。
 * 这里不用 `next.config.js` 的 redirects：那是全局匹配，会把将来可能
 * 出现的 `/sources/xxx` 子路径也一起吃掉；页面级重定向只管这一条路径，
 * 语义更准。
 */
export default function SourcesRedirect() {
  permanentRedirect('/library' as never)
}
