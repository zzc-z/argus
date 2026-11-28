/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@argus/shared'],
  // 顶层 typedRoutes (Next 15 GA)；experimental.* 已废
  typedRoutes: true,
  // CSS Modules: Next 15 内置 .module.css 支持（*.module.less 不内置）
  // AGENTS.md §16.2 描述 "Next 历来对 less 都不内置支持，需要手动配 less-loader"
  // 我们选择改用 .module.css 零配置方案，删 less-loader / css-loader / fix-loader
  // 旧路由 → 新路由（改版决策 1）：
  //   /sources → /library   （资料库改名）
  //
  // 放在这里而不是页面里写 permanentRedirect：页面级重定向要等 layout 的
  // AuthGuard 跑完才生效——守卫会先渲染"连不上服务端"的提示页，用户看到的是
  // 报错而不是跳转。next.config.js 的 redirects 在渲染前就返回 308。
  //
  // 永久重定向（308）：旧地址可能是别人分享出去的链接，改了要留住。
  //
  // **/add-sources 暂时不重定向**：改版决策 2 要把它改成资料库里的弹窗，
  // 但那个弹窗是阶段 1B 的活。在弹窗落地前页面还得留着——资料库的
  // 「上传新资料」按钮指向它，提前重定向会让那个按钮变成「跳回本页」
  // 的死循环（308 → /library → 点按钮 → 308 → …）。等弹窗上线、页面
  // 删掉时再把这条加上。
  redirects() {
    return [{ source: '/sources', destination: '/library', permanent: true }];
  },
};
module.exports = nextConfig;
