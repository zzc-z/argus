/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@argus/shared'],
  // 顶层 typedRoutes (Next 15 GA)；experimental.* 已废
  typedRoutes: true,
  // CSS Modules: Next 15 内置 .module.css 支持（*.module.less 不内置）
  // AGENTS.md §16.2 描述 "Next 历来对 less 都不内置支持，需要手动配 less-loader"
  // 我们选择改用 .module.css 零配置方案，删 less-loader / css-loader / fix-loader
  // 旧路由 → 新路由：
  //   /sources     → /library   （资料库改名，改版决策 1）
  //   /add-sources → /library   （「添加资料」改成资料库里的弹窗，改版决策 2）
  //
  // 放在这里而不是页面里写 permanentRedirect：页面级重定向要等 layout 的
  // AuthGuard 跑完才生效——守卫会先渲染"连不上服务端"的提示页，用户看到的是
  // 报错而不是跳转。next.config.js 的 redirects 在渲染前就返回 308。
  //
  // 永久重定向（308）：旧地址可能是别人分享出去的链接，改了要留住。
  redirects() {
    return [
      // 首页没有自己的内容，直接进研究页。用临时重定向（307）：308 会被浏览器长期缓存，
      // 以后要在 / 放落地页时，老用户仍会被带走。
      { source: '/', destination: '/explore', permanent: false },
      { source: '/sources', destination: '/library', permanent: true },
      { source: '/add-sources', destination: '/library', permanent: true },
    ];
  },
};
module.exports = nextConfig;
