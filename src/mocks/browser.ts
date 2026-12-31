import { http, HttpResponse, passthrough } from 'msw'
import { setupWorker } from 'msw/browser'
import { previewHandlers } from './handlers/previewHandlers'
import { authHandlers } from './handlers/authHandlers'
import { identityHandlers } from './handlers/identityHandlers'
import { agentHandlers } from './handlers/agentHandlers'
import { knowledgeHandlers } from './handlers/knowledgeHandlers'
import { activityHandlers } from './handlers/activityHandlers'

export const worker = setupWorker(
    http.all('/api/pos-runtime/*', () => passthrough()),
    http.all('/api/companies/*', () => passthrough()),
    http.all('/api/groups/*', () => passthrough()),
    http.all('/api/item-library/*', () => passthrough()),
    http.all('/api/pos-catalogs/*', () => passthrough()),
    http.all('/api/pos-entry/*', () => passthrough()),

  ...previewHandlers, ...authHandlers, ...identityHandlers,
  ...agentHandlers, ...knowledgeHandlers, ...activityHandlers,
  http.all('/api/*', () => HttpResponse.json({
    message: 'This action is not available in the frontend demo. No backend is connected.',
  }, { status: 501 })),
)

