export const api = {
  client: {
    requestFailed: '请求失败（{status}）',
    network: '连不上后端服务，请确认它已启动、网络正常',
    localError: '页面处理数据时出错：{message}',
    noStream: '浏览器不支持流式响应',
  },
  health: {
    probing: '正在探测后端服务…',
    alive: '{service} {version} · 进程存活',
    unreachable: '后端服务不可达：{message}',
    unknownError: '未知错误',
  },
  notifications: {
    justNow: '刚刚',
  },
}
