export const notifications = {
  page: {
    console: '控制台',
    sourcePill: '来源：浏览器本地存储',
    title: '通知中心 / Notifications',
    unread: '[{count} 条未读]',
    description: '只列出其他页面在本次浏览中推送到本地的事件，后端不保存通知历史',
    markAllRead: '全部标为已读',
    emptyTitle: '暂无通知事件',
    emptyDescription:
      '后端目前没有通知服务——数据库里没有 notifications 表，也没有 /api/v1/notifications 接口，所以这里不会展示任何历史通知。通知中心只显示由其他页面在运行时推送到本浏览器的事件（写入 localStorage 的 argus:notifications-extra）；目前没有事件被推送，列表为空。',
    sectionTitle: '推送事件 / Pushed Events',
    sectionCount: '{count} 条',
  },
  health: {
    title: '后端服务健康',
    checking: '检查中…',
    requestFailed: '健康检查请求失败',
    service: '服务',
    version: '版本',
    detail: '详情',
    probe: '探针：/api/v1/healthz',
  },
  item: {
    trend: '波动:',
    markRead: '标为已读',
    dismiss: '移除该事件',
  },
}
