export const errorPages = {
  unknownUserAgent: '未知',
  notFound: {
    title: '页面不存在',
    subtitle: '你访问的地址没有对应的页面。它可能已被移动、链接有误，或者地址拼写有误。',
    suggestion: '确认地址拼写；若从站内其它页面跳转，可能是该路径已调整。',
    summary: '路由未匹配到任何页面',
  },
  serverError: {
    title: '服务端出错了',
    subtitle:
      '这次请求在服务端处理时失败了。如果你在 /explore 发起了一次研究，那次研究没有完成——重新提问即可，不需要清理任何东西。',
    suggestion: '稍后重试；若持续出现，请把上面的 trace id 提供给工程团队。',
    summary: '服务端处理请求时发生错误',
  },
  header: {
    back: '返回工作台',
  },
  actions: {
    backToDashboard: '返回研究看板',
    newResearch: '开始一次新的研究',
  },
  footer: {
    backToDashboard: '返回研究看板',
  },
  drawer: {
    title: '访问诊断信息 (Diagnostics)',
    meta: 'JSON · 本次访问',
    note: '以上信息由浏览器本地采集，未上报任何服务器',
    export: '导出 JSON',
  },
  trace: {
    copied: '已复制',
    clickToCopy: '点击复制',
    path: '路径: {path}',
  },
}
