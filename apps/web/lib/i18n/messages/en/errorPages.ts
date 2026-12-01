import type { errorPages as source } from '../zh-CN/errorPages'

export const errorPages: typeof source = {
  unknownUserAgent: 'Unknown',
  notFound: {
    title: 'Page not found',
    subtitle:
      'There’s no page at this address. It may have moved, the link may be broken, or the address may be misspelled.',
    suggestion:
      'Check the spelling of the address. If you came from another page on this site, the path may have changed.',
    summary: 'No page matched this route',
  },
  serverError: {
    title: 'Something went wrong on the server',
    subtitle:
      'The server failed to process this request. If you started research on /explore, it didn’t finish — just ask again; there’s nothing to clean up.',
    suggestion:
      'Try again later. If it keeps happening, share the trace id above with the engineering team.',
    summary: 'The server hit an error while processing the request',
  },
  header: {
    back: 'Back to workspace',
  },
  actions: {
    backToDashboard: 'Back to dashboard',
    newResearch: 'Start new research',
  },
  footer: {
    backToDashboard: 'Back to dashboard',
  },
  drawer: {
    title: 'Diagnostics',
    meta: 'JSON · This visit',
    note: 'Collected locally by your browser. Nothing was sent to any server.',
    export: 'Export JSON',
  },
  trace: {
    copied: 'Copied',
    clickToCopy: 'Click to copy',
    path: 'Path: {path}',
  },
}
