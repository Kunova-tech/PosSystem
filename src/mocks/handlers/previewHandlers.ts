import { http, HttpResponse } from 'msw'
import { identityCompanies, identityCompanyGroups, identityOrganizations, identityPositions } from '../data/identity'
import { knowledgeBases } from '../data/knowledge'
import { useAuthStore } from '@/stores/authStore'
import { seedUsers, toPublicUser } from '../data/users'

// Browser-only fixtures. No server, database or provider connection is used.
const capabilities = { canRead: true, canCreate: false, canUpdate: false, canDelete: false }
const companyId = (request: Request) => new URL(request.url).searchParams.get('companyId') ?? 'company-retail'
const permissions = ['organization.read', 'identity.employees.read', 'roles.read', 'audit.read']

export const previewHandlers = [
  http.post('/api/auth/refresh', () => {
    const { user, accessToken } = useAuthStore.getState()
    return user ? HttpResponse.json({ user, accessToken }) : HttpResponse.json({ message: 'Sign in to the demo.' }, { status: 401 })
  }),
  http.post('/api/auth/logout', () => HttpResponse.json({ message: 'Signed out of the demo.' })),
  http.post('/api/auth/login/tac/send', async ({ request }) => {
    const body = await request.json() as { email?: string }
    if (body.email?.trim().toLowerCase() !== seedUsers[0].email) return HttpResponse.json({ message: 'Use demo@aios.dev to preview this frontend.' }, { status: 422 })
    return HttpResponse.json({ message: 'Demo code is ready. No email is sent.', demoHint: 'Demo OTP: 123456', resendCooldown: 5 })
  }),
  http.post('/api/auth/login/tac/verify', async ({ request }) => {
    const body = await request.json() as { email?: string; code?: string }
    if (body.email?.trim().toLowerCase() !== seedUsers[0].email || body.code !== '123456') return HttpResponse.json({ message: 'Use demo@aios.dev to preview this frontend.' }, { status: 422 })
    return HttpResponse.json({ accessToken: `access_${seedUsers[0].id}`, user: { ...toPublicUser(seedUsers[0]), isOwner: true, canManageUsers: true } })
  }),
  http.get('/api/identity/accessible-entities', () => HttpResponse.json({ companies: identityCompanies, groups: identityCompanyGroups })),
  http.get('/api/identity/organization-companies', () => HttpResponse.json({ items: identityCompanies.map(item => ({ ...item, ...capabilities })) })),
  http.get('/api/identity/entities/permissions/effective', () => HttpResponse.json(Object.fromEntries([...identityCompanies, ...identityCompanyGroups].map(item => [item.id, permissions])))),
  http.get('/api/identity/entities/:id/permissions/effective', () => HttpResponse.json({ permissions })),
  http.get('/api/identity/organizations', ({ request }) => HttpResponse.json({ ...capabilities, items: identityOrganizations.filter(item => item.companyId === companyId(request)).map(item => ({ ...item, version: 0 })) })),
  http.get('/api/identity/positions', ({ request }) => HttpResponse.json({ items: identityPositions.filter(item => item.companyId === companyId(request)).map((item, index) => ({ ...item, version: 0, levelRank: index === 0 ? 0 : 6, reportsToPositionId: index === 0 ? null : 'pos-ceo', employeeCount: 0, assignmentCount: 0 })) })),
  http.get('/api/identity/groups/:id/organizations', () => HttpResponse.json({ items: [] })),
  http.get('/api/identity/groups/:id/positions', () => HttpResponse.json({ items: [] })),
  http.get('/api/ai/agents/knowledge-bases', ({ request }) => HttpResponse.json({ items: knowledgeBases.filter(item => item.companyId === companyId(request)) })),
  http.get('/api/ai/knowledge/permissions', () => HttpResponse.json({ canRead: true, canWrite: false, canPromote: false, canUseTemplates: false, canOverseeTemplates: false })),
  http.get('/api/ai/providers', ({ request }) => HttpResponse.json({ items: [{
    id: 'demo-provider', companyId: companyId(request), name: 'Demo Provider', providerType: 'openai', baseUrl: '', enabled: true, hasApiKey: false, version: 0,
    connectionRevision: 0, verificationStatus: 'not_verified', verificationRevision: null, verificationModelId: null, verificationCheckedAt: null,
    verificationLastSuccessAt: null, verificationErrorCode: null, verificationErrorMessage: null,
  }] })),
  http.get('/api/ai/models', ({ request }) => HttpResponse.json({ count: 1, items: [{
    id: 'demo-model', companyId: companyId(request), providerId: 'demo-provider', modelId: 'demo-model', name: 'Demo Model', type: 'chat', status: 'active',
    description: 'Sample model for layout preview. No model is called.', contextWindow: 8192, catalogContextWindow: 8192, configuredContextWindow: null,
    capabilities: null, capabilitiesCheckedAt: null, capabilityError: null, version: 0,
  }] })),
  http.get('/api/ai/model-preferences', ({ request }) => HttpResponse.json({ companyId: companyId(request), defaultModelConfigId: 'demo-model', recommendedModelConfigIds: [], version: 0, storageReady: true })),
  http.get('/api/ai/tools', () => HttpResponse.json({ items: [] })),
  http.get('/api/ai/mcp/servers', () => HttpResponse.json({ items: [] })),
]
