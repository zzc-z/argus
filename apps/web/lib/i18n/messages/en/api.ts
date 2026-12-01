import type { api as source } from '../zh-CN/api'

export const api: typeof source = {
  client: {
    requestFailed: 'Request failed ({status})',
    network: 'Network interrupted or service temporarily unavailable',
    localError: 'Error while processing data on the page: {message}',
    noStream: 'Your browser doesn’t support streaming responses',
  },
  health: {
    probing: 'Checking backend service…',
    alive: '{service} {version} · process alive',
    unreachable: 'Backend service unreachable: {message}',
    unknownError: 'Unknown error',
  },
  notifications: {
    justNow: 'Just now',
  },
}
