import { http, HttpResponse, passthrough } from 'msw'

const companyId = 'company-j1'
const merchantId = 'merchant-acme'
const agentId = '4115e177-5d14-4b54-b6c5-7105609f3166'
const providerId = 'provider-test'
const modelId = 'test/model'
const modelConfigId = 'model-config-test'
const createdAt = '2026-11-03T00:00:00Z'

const user = {
  id: 'user-test',
  email: 'mcp-local@example.test',
  name: 'MCP Local Tester',
  mfaEnabled: false,
  profileComplete: true,
  isOwner: true,
}

const company = {
  id: companyId,
  merchantId,
  code: 'J1',
  name: 'J1 MCP Simulation',
  status: 'active',
  createdAt,
  memberCount: 1,
}

const capabilities = {
  chat: true,
  vision: false,
  toolCalling: true,
  contextWindow: 32000,
}

const agent = {
  id: agentId,
  companyId,
  merchantId,
  name: 'HR Agent',
  description: 'Local MCP simulation',
  category: 'HR',
  status: 'active',
  createdAt,
  version: 0,
  knowledgeBaseCount: 0,
  knowledgeBaseIds: [],
  model: {
    provider: 'auto',
    model: modelId,
    binding: { providerId, modelConfigId },
    temperature: 0.3,
    topP: 1,
    maxTokens: 2048,
  },
}

const provider = {
  id: providerId,
  companyId,
  name: 'Local Simulation',
  providerType: 'openrouter',
  baseUrl: 'https://openrouter.ai/api/v1',
  enabled: true,
  hasApiKey: true,
  version: 0,
  connectionRevision: 0,
  verificationStatus: 'verified',
  verificationRevision: 0,
  verificationModelId: modelId,
  verificationCheckedAt: createdAt,
  verificationLastSuccessAt: createdAt,
  verificationErrorCode: null,
  verificationErrorMessage: null,
}

const model = {
  id: modelConfigId,
  companyId,
  providerId,
  modelId,
  name: 'MCP Simulation Model',
  type: 'chat',
  status: 'enabled',
  description: '',
  contextWindow: 32000,
  catalogContextWindow: 32000,
  capabilities,
  capabilitiesCheckedAt: createdAt,
  capabilityError: null,
  version: 0,
}

export const mcpLocalSimulationHandlers = [
  http.post('/api/auth/refresh', () =>
    HttpResponse.json({ accessToken: 'simulated-token', user }),
  ),

  http.get('/api/identity/accessible-companies', () =>
    HttpResponse.json({ items: [company] }),
  ),
  http.get('/api/identity/companies', () =>
    HttpResponse.json({ items: [company] }),
  ),

  http.get('/api/ai/agents', () => HttpResponse.json({ items: [agent] })),
  http.get('/api/ai/agents/:id', ({ params }) =>
    params.id === agentId
      ? HttpResponse.json({ agent, knowledgeBaseIds: [] })
      : HttpResponse.json({ message: 'Agent not found.' }, { status: 404 }),
  ),

  http.get('/api/ai/providers', () =>
    HttpResponse.json({ items: [provider] }),
  ),
  http.get('/api/ai/models', () =>
    HttpResponse.json({ items: [model], count: 1 }),
  ),
  http.get('/api/ai/model-preferences', () =>
    HttpResponse.json({
      companyId,
      defaultModelConfigId: modelConfigId,
      recommendedModelConfigIds: [modelConfigId],
      version: 0,
      storageReady: true,
    }),
  ),
  http.get('/api/ai/model-capabilities', () =>
    HttpResponse.json({
      ok: true,
      modelId,
      capabilities,
      supportsTemperature: false,
    }),
  ),
  http.post('/api/ai/knowledge/search', () =>
    HttpResponse.json({ sources: [], scanned: 0, matched: 0, scope: '' }),
  ),

  http.post('/api/local-mcp/chat', () => passthrough()),
  http.post('/api/local-mcp/cancel', () => passthrough()),

  http.all('/api/*', ({ request }) =>
    HttpResponse.json(
      { message: `Missing MCP simulation fixture: ${request.method} ${new URL(request.url).pathname}` },
      { status: 503 },
    ),
  ),
]