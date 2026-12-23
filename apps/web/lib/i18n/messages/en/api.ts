import type { api as source } from '../zh-CN/api'

export const api: typeof source = {
  client: {
    requestFailed: 'Request failed ({status})',
    network: 'Can’t reach the backend service. Check that it is running and your network is up',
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
