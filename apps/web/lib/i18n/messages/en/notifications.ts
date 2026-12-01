import type { notifications as source } from '../zh-CN/notifications'

export const notifications: typeof source = {
  page: {
    console: 'Console',
    sourcePill: 'Source: browser local storage',
    title: 'Notifications',
    unread: '[{count} unread]',
    description: 'Only events pushed locally by other pages during this session are listed; the backend keeps no notification history',
    markAllRead: 'Mark all as read',
    emptyTitle: 'No notifications',
    emptyDescription:
      'The backend has no notification service yet: there is no notifications table and no /api/v1/notifications endpoint, so no notification history is shown here. Notifications only lists events that other pages push to this browser at runtime (stored in localStorage under argus:notifications-extra). No events have been pushed, so the list is empty.',
    sectionTitle: 'Pushed events',
    sectionCount: '{count, plural, one {# item} other {# items}}',
  },
  health: {
    title: 'Backend health',
    checking: 'Checking…',
    requestFailed: 'Health check request failed',
    service: 'Service',
    version: 'Version',
    detail: 'Details',
    probe: 'Probe: /api/v1/healthz',
  },
  item: {
    trend: 'Trend:',
    markRead: 'Mark as read',
    dismiss: 'Remove event',
  },
}
