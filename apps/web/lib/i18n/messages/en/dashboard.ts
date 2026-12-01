import type { dashboard as source } from '../zh-CN/dashboard'

export const dashboard: typeof source = {
  page: {
    title: 'Research Dashboard',
    greeting: 'Welcome back, {name}',
    defaultName: 'researcher',
    topologyReady: 'Reasoning topology ready',
    notifications: 'Notifications',
    preferences: 'Preferences',
    newResearch: 'New research',
    loading: 'Loading dashboard…',
    loadFailed: 'Couldn’t load the dashboard: {message}',
    loadFailedFallback: 'Load failed',
    retry: 'Retry',
  },
  view: {
    kpi: {
      reports: { label: 'My reports', sub: 'generated', prefix: 'Latest ', suffix: '' },
      sources: { label: 'My documents', sub: 'documents', prefix: 'Services ', suffix: ' ready' },
      chunks: { label: 'Retrieval chunks', sub: 'searchable chunks', prefix: 'Embedded ', suffix: '' },
      tokens: { label: 'Total tokens', sub: 'input + output', prefix: 'Input ', suffix: ' / output {output}' },
    },
    none: 'none yet',
    unknown: 'unknown',
    activityMeta: 'Input {input} / output {output} tokens · took {elapsed}',
    citationBadge: '{count, plural, one {# citation} other {# citations}}',
    justNow: 'just now',
    minutesAgo: '{count, plural, one {# minute ago} other {# minutes ago}}',
    hoursAgo: '{count, plural, one {# hour ago} other {# hours ago}}',
    daysAgo: '{count, plural, one {# day ago} other {# days ago}}',
    monthsAgo: '{count, plural, one {# month ago} other {# months ago}}',
    seconds: '{value}s',
  },
  recentActivity: {
    title: 'Recent activity',
    live: 'Live',
    viewAll: 'View all logs',
  },
  exploreGrid: {
    title: 'Continue your research',
    meta: 'Recent updates and context hits',
    newResearch: 'New research',
    citations: '{count, plural, one {# citation} other {# citations}}',
    tokens: '{input} input / {output} output tokens',
    viewReport: 'View report',
  },
}
