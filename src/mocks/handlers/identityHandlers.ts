import { bypass, HttpResponse, http } from 'msw'
import type { ActivatedAccount } from '@/modules/core/auth/types/auth'
import { useAuthStore } from '@/stores/authStore'
import { useCompanyStore } from '@/stores/companyStore'
import { i18n } from '@/i18n'
import { fetchInvitationOrganization } from '@/modules/core/identity/services/organizationService'
import { apiRequest, ApiError } from '@/services/httpClient'
import {
  MOCK_MFA_CODE,
  activateInvitedMockUser,
  setMockUserMfaEnabled,
  updateMockAuthUser,
} from '@/mocks/data/users'
import {
  mockInvitationOptions,
  DEMO_MERCHANT_ID,
  identityCompanies,
  identityMemberships,
  identityOrganizations,
  identityPositions,
  identityUsers,
} from '@/mocks/data/identity'
import type {
  InvitationPayload,
  CompanyRecord,
  IdentityProfilePayload,
  IdentityUser,
  MembershipRecord,
} from '@/modules/core/identity/types/identity'

function createId(prefix: string) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`
}

function companyMemberCount(companyId: string) {
  const userIds = new Set(
    identityMemberships
      .filter((item) => item.companyId === companyId && item.status === 'active')
      .map((item) => item.userId),
  )
  return userIds.size
}

function withMemberCount(company: CompanyRecord) {
  return {
    ...company,
    memberCount: companyMemberCount(company.id),
  }
}

type SavedDirectory = {
  users: IdentityUser[]
  memberships: {
    id: string; userId: string; companyCode: string; status: MembershipRecord['status']
    validFrom: string; validTo: string | null; departmentId: string | null; positionId: string | null; departmentName: string | null; positionName: string | null; departmentDeleted: boolean; positionDeleted: boolean; departmentInactive: boolean; positionInactive: boolean
  }[]
}

const directoryRequests = new Map<string, Promise<SavedDirectory>>()
const directoryControllers = new Map<string, { companyId: string; controller: AbortController }>()
let companyLookup: { token: string; controller: AbortController; promise: Promise<{ items: { id: string; code: string }[] }> } | undefined

function directoryCompanyIds(token: string) {
  if (companyLookup?.token === token) return companyLookup.promise
  const controller = new AbortController()
  const promise = apiRequest<{ items: { id: string; code: string }[] }>('/api/identity/organization-companies', { cache: 'no-store', auth: true, signal: controller.signal })
    .then(result => ({ items: result.items.map(({ id, code }) => ({ id, code })) }))
  const lookup = { token, controller, promise }
  companyLookup = lookup
  void promise.catch(() => { if (companyLookup === lookup) companyLookup = undefined })
  return promise
}

function cancelDirectoryLoads(companyId?: string) {
  for (const [key, entry] of directoryControllers) if (companyId === undefined || entry.companyId !== companyId) {
    entry.controller.abort(); directoryControllers.delete(key); directoryRequests.delete(key)
  }
}
useAuthStore.subscribe((state, previous) => {
  if (state.accessToken !== previous.accessToken || state.user?.id !== previous.user?.id) { cancelDirectoryLoads(); companyLookup?.controller.abort(); companyLookup = undefined }
})
useCompanyStore.subscribe((state, previous) => {
  if (state.companyId !== previous.companyId) cancelDirectoryLoads(state.companyId)
})

async function loadSavedDirectory(requestedCompanyId?: string, userId?: string): Promise<SavedDirectory | undefined> {
  const activeCompanyId = useCompanyStore.getState().companyId
  const companyId = requestedCompanyId || useCompanyStore.getState().companyId
  const token = useAuthStore.getState().accessToken
  if (!token?.startsWith('backend_')) return undefined
  const result = await directoryCompanyIds(token)
  if (useAuthStore.getState().accessToken !== token || useCompanyStore.getState().companyId !== activeCompanyId) throw new DOMException('Directory scope changed', 'AbortError')
  const code = identityCompanies.find(company => company.id === companyId)?.code
  const company = result.items.find(company => company.id === companyId || company.code === code) || (!requestedCompanyId ? result.items[0] : undefined)
  if (!company) throw new ApiError(String(i18n.t('org.accessDenied')), 403)
  const key = JSON.stringify([token, company.id, userId])
  if (!directoryRequests.has(key)) {
    const controller = new AbortController()
    directoryControllers.set(key, { companyId: identityCompanies.find(item => item.code === company.code)?.id || company.id, controller })
    const pending = apiRequest<SavedDirectory>('/api/identity/directory?companyId=' + encodeURIComponent(company.id) + (userId ? '&userId=' + encodeURIComponent(userId) : ''), { cache: 'no-store', auth: true, signal: controller.signal }).then(directory => {
      controller.signal.throwIfAborted()
      for (const user of directory.users) {
        const existing = identityUsers.find(item => item.id === user.id || item.email === user.email)
        if (existing) Object.assign(existing, user)
        else identityUsers.push(user)
      }
      const savedUserIds = new Set(directory.users.map(user => user.id))
      for (let i = identityMemberships.length - 1; i >= 0; i--) {
        if (savedUserIds.has(identityMemberships[i]!.userId)) identityMemberships.splice(i, 1)
      }
      for (const membership of directory.memberships) {
        const company = identityCompanies.find(item => item.code === membership.companyCode)
        if (company) identityMemberships.push({
          id: membership.id, merchantId: DEMO_MERCHANT_ID, userId: membership.userId,
          companyId: company.id, organizationId: membership.departmentId || null, positionId: membership.positionId || null, roleIds: [],
          organizationName: membership.departmentName, positionName: membership.positionName, organizationDeleted: membership.departmentDeleted, positionDeleted: membership.positionDeleted, organizationInactive: membership.departmentInactive, positionInactive: membership.positionInactive,
          isPrimary: false, status: membership.status,
          validFrom: membership.validFrom.slice(0, 10), validTo: membership.validTo?.slice(0, 10) ?? null,
        })
      }
      return directory
    }).finally(() => { if (directoryRequests.get(key) === pending) { directoryRequests.delete(key); directoryControllers.delete(key) } })
    directoryRequests.set(key, pending)
  }
  return directoryRequests.get(key)!
}

function directoryActor(request: Request) {
  const session = useAuthStore.getState()
  if (session.accessToken?.startsWith('backend_') && request.headers.get('Authorization') === 'Bearer ' + session.accessToken) {
    return identityUsers.find(u => u.id === session.user?.id)
  }
  const id = /^Bearer access_(.+)$/.exec(request.headers.get('Authorization') || '')?.[1]
  return identityUsers.find(u => u.id === id)
}

function canAccessCompany(request: Request, companyId: string | null | undefined) {
  const actor = directoryActor(request)
  const company = identityCompanies.find(item => item.id === companyId && item.merchantId === DEMO_MERCHANT_ID && item.status === 'active')
  if (!actor || actor.status !== 'active' || !company) return false
  if (actor.isOwner) return true
  const today = new Date().toLocaleDateString('en-CA')
  return identityMemberships.some(item => item.userId === actor.id && item.merchantId === company.merchantId && item.companyId === company.id && item.status === 'active' && item.validFrom <= today && (!item.validTo || item.validTo >= today))
}

function companyAccessDenied() {
  return HttpResponse.json({ message: 'You do not have access to this company.' }, { status: 403 })
}

async function saveInvitation(request: Request, id?: string) {
  const actor = directoryActor(request)
  if (!actor?.isOwner && !actor?.canManageUsers && !actor?.canInvite) return HttpResponse.json({ message: 'You do not have permission to invite users.' }, { status: 403 })
  const existing = id ? identityUsers.find(u => u.id === id) : undefined
  if (id && !existing) return HttpResponse.json({ message: 'User not found.' }, { status: 404 })
  if (existing && !actor?.isOwner) return HttpResponse.json({ message: 'Only the owner can edit existing invitation drafts.' }, { status: 403 })
  if (existing && existing.status !== 'draft') return HttpResponse.json({ message: 'Only drafts can be edited here.' }, { status: 409 })
  const body = await request.json() as InvitationPayload
  if (!Array.isArray(body.assignments) || !body.assignments.length) return HttpResponse.json({ message: String(i18n.t('users.requiredCompany')) }, { status: 400 })
  const email = body.email?.trim().toLowerCase()
  const options = mockInvitationOptions(true)
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || (body.settings?.sendNow && (!body.fullName?.trim() || !body.assignments?.length)) || !Array.isArray(body.assignments) || body.settings?.expiryDays !== 7 || !['en', 'zh-CN'].includes(body.settings.language)) {
    return HttpResponse.json({ message: 'Complete the staff details and invitation settings.' }, { status: 400 })
  }
  if (body.placementCompanyId !== useCompanyStore.getState().companyId) return companyAccessDenied()
  let placementCompanyId = ''
  try {
    const catalog = await fetchInvitationOrganization(body.placementCompanyId)
    placementCompanyId = catalog.companyId
    options.departments = catalog.departments

  } catch (error) { return HttpResponse.json({ message: error instanceof ApiError ? error.message : String(i18n.t('users.errCreate')) }, { status: error instanceof ApiError ? error.status : 500 }) }
  const selectedDepartment = options.departments.find(d => d.id === body.departmentId)
  if (typeof body.departmentId !== 'string' || typeof body.positionId !== 'string' ||
    (body.departmentId && !selectedDepartment) ||
    (body.positionId && !selectedDepartment?.positions.some(p => p.id === body.positionId))) {
    return HttpResponse.json({ message: 'Select a valid department and position.' }, { status: 400 })
  }
  const companyIds = new Set<string>()
  for (const assignment of body.assignments) {
    const company = options.companies.find(c => c.id === assignment.companyId)
    const department = options.departments.find(d => d.id === assignment.organizationId)
    if (assignment.organizationId !== (assignment.companyId === body.placementCompanyId ? body.departmentId : '') || assignment.positionId !== (assignment.companyId === body.placementCompanyId ? body.positionId : '') || !company || companyIds.has(assignment.companyId) || (assignment.organizationId && !department) || (assignment.positionId && !department?.positions.some(p => p.id === assignment.positionId)) || !Array.isArray(assignment.roleIds) || assignment.roleIds.some(id => !options.roles.some(r => r.id === id))) {
      return HttpResponse.json({ message: 'Invalid company, department, position or role assignment.' }, { status: 400 })
    }
    companyIds.add(assignment.companyId)
  }
  if (identityUsers.some(u => u.email === email && u.id !== existing?.id)) return HttpResponse.json({ message: 'This email already has an account. Add a membership to the existing user.' }, { status: 409 })
  const user: IdentityUser = {
    id: existing?.id ?? createId('user'), email, displayName: body.fullName?.trim() || email.split('@')[0]!, fullName: body.fullName?.trim() || '', phone: body.phone?.trim() || '',
    avatarUrl: '', language: body.settings.language, timezone: 'Asia/Kuala_Lumpur', status: body.settings.sendNow ? 'invited' : 'draft',
    signInMethod: null, mfaEnabled: false, lastActiveAt: null, createdAt: existing?.createdAt ?? new Date().toISOString(),
    createdBy: existing?.createdBy ?? actor?.displayName,
    requireMfa: Boolean(body.requireMfa || options.companies.some(c => companyIds.has(c.id) && c.requireMfa)),
    canInvite: Boolean(body.canInvite), invitationSettings: body.settings,
    invitationDraft: body.settings.sendNow ? undefined : structuredClone(body),
  }
  if (body.settings.sendNow) {
    const invitation = await apiRequest<{ userId: string }>('/api/identity/invitations', {
      method: 'POST',
      auth: true,
      body: {
        userId: user.id, email: user.email, fullName: user.fullName,
        companyCodes: identityCompanies.filter(c => companyIds.has(c.id)).map(c => c.code),
        requireMfa: Boolean(body.requireMfa), language: body.settings.language,
        personalMessage: body.settings.personalMessage, departmentId: body.departmentId, positionId: body.positionId, placementCompanyId,
      },
    })
    user.id = invitation.userId
  }
  if (existing) {
    for (let i = identityMemberships.length - 1; i >= 0; i--) {
      if (identityMemberships[i]?.userId === existing.id) identityMemberships.splice(i, 1)
    }
    Object.assign(existing, user)
  } else identityUsers.push(user)
  body.assignments.forEach((assignment, index) => identityMemberships.push({
    id: createId('mem'), merchantId: DEMO_MERCHANT_ID, userId: user.id, companyId: assignment.companyId,
    organizationId: assignment.organizationId || null, positionId: assignment.positionId || null, roleIds: [...new Set(assignment.roleIds)],
    isPrimary: index === 0, status: 'invited', validFrom: new Date().toISOString().slice(0, 10), validTo: null,
  }))
  return HttpResponse.json(user, { status: existing ? 200 : 201 })
}

export const identityHandlers = [
  http.get('/api/identity/accessible-companies', async ({ request }) => {
    await loadSavedDirectory()
    return HttpResponse.json({ items: identityCompanies.filter(company => canAccessCompany(request, company.id)).map(withMemberCount) })
  }),
  http.post('/api/auth/invitations/:token/activate', async ({ request }) => {
    const response = await fetch(bypass(request))
    const result = await response.json()
    if (!response.ok) return HttpResponse.json(result, { status: response.status })
    activateInvitedMockUser(result as ActivatedAccount)
    return HttpResponse.json(result)
  }),
  http.get('/api/identity/invitation-options', async ({ request }) => {
    await loadSavedDirectory()
    const actor = directoryActor(request)
    const options = mockInvitationOptions(Boolean(actor?.isOwner || actor?.canManageUsers || actor?.canInvite))
    return HttpResponse.json({
      ...options,
      companies: options.companies.filter(company => canAccessCompany(request, company.id)),
      departments: options.departments.filter(department => canAccessCompany(request, identityOrganizations.find(item => item.id === department.id)?.companyId)),
    })
  }),
  http.get('/api/identity/meta', () => {
    return HttpResponse.json({
      merchantId: DEMO_MERCHANT_ID,
      companies: identityCompanies,
    })
  }),

  http.get('/api/identity/users', async ({ request }) => {
    let saved: SavedDirectory | undefined
    try { saved = await loadSavedDirectory(new URL(request.url).searchParams.get('companyId') || undefined) } catch (error) { return HttpResponse.json({ message: error instanceof ApiError ? error.message : String(i18n.t('users.errLoad')) }, { status: error instanceof ApiError ? error.status : 500 }) }
    const allowed = saved ? new Set(saved.users.map(user => user.id)) : null
    if (allowed && useAuthStore.getState().user?.isOwner) for (const user of identityUsers) if (user.status === 'draft' && identityMemberships.some(m => m.userId === user.id && m.companyId === useCompanyStore.getState().companyId)) allowed.add(user.id)
    return HttpResponse.json({ items: identityUsers.filter(user => !allowed || allowed.has(user.id)).filter(u => directoryActor(request)?.isOwner || directoryActor(request)?.canManageUsers || u.id === directoryActor(request)?.id || !u.isOwner) })
  }),

  http.get('/api/identity/users/:id', async ({ params, request }) => {
    let saved: SavedDirectory | undefined
    try { saved = await loadSavedDirectory(new URL(request.url).searchParams.get('companyId') || undefined, String(params.id)) } catch (error) { return HttpResponse.json({ message: error instanceof ApiError ? error.message : String(i18n.t('users.errLoadUser')) }, { status: error instanceof ApiError ? error.status : 500 }) }
    const user = identityUsers.find((item) => item.id === params.id && (!saved || saved.users.some(user => user.id === item.id)))
    if (!user || (user.isOwner && !directoryActor(request)?.isOwner && !directoryActor(request)?.canManageUsers && user.id !== directoryActor(request)?.id)) {
      return HttpResponse.json({ message: 'User not found.' }, { status: 404 })
    }

    const memberships = identityMemberships
      .filter((item) => item.userId === user.id && (!saved || saved.memberships.some(membership => membership.id === item.id)))
      .map((item) => ({
        ...item,
        companyName:
          identityCompanies.find((company) => company.id === item.companyId)?.name ?? null,
        organizationName:
          item.organizationDeleted ? String(i18n.t('users.removedDepartmentName', { name: item.organizationName || '' })) : item.organizationName ?? identityOrganizations.find((org) => org.id === item.organizationId)?.name ?? null,
        positionName:
          item.positionDeleted ? String(i18n.t('users.removedPositionName', { name: item.positionName || '' })) : item.positionName ?? identityPositions.find((position) => position.id === item.positionId)?.name ?? null,
      }))

    const actor = directoryActor(request)
    const canReadPhone = actor?.isOwner || actor?.canManageUsers || actor?.id === user.id
    return HttpResponse.json({ user: canReadPhone ? user : { ...user, phone: user.phone ? '••••••••' : '' }, memberships })
  }),

  http.post('/api/identity/users/:id/mfa/disable', async ({ params, request }) => {
    const user = identityUsers.find((item) => item.id === params.id)
    if (!user) {
      return HttpResponse.json({ message: 'User not found.' }, { status: 404 })
    }

    if (!user.mfaEnabled) {
      return HttpResponse.json({ message: 'MFA is not enabled for this user.' }, { status: 400 })
    }

    const body = (await request.json()) as { code?: string }
    if (body.code !== MOCK_MFA_CODE) {
      return HttpResponse.json({ message: 'Invalid verification code.' }, { status: 400 })
    }

    setMockUserMfaEnabled(user.id, false)
    return HttpResponse.json({
      user,
      message: `MFA disabled for ${user.displayName}.`,
    })
  }),

  http.post('/api/identity/users/:id/mfa/enable', async ({ params, request }) => {
    const user = identityUsers.find((item) => item.id === params.id)
    if (!user) {
      return HttpResponse.json({ message: 'User not found.' }, { status: 404 })
    }

    if (user.mfaEnabled) {
      return HttpResponse.json({ message: 'MFA is already enabled for this user.' }, { status: 400 })
    }

    const body = (await request.json()) as { code?: string }
    if (body.code !== MOCK_MFA_CODE) {
      return HttpResponse.json({ message: 'Invalid verification code.' }, { status: 400 })
    }

    setMockUserMfaEnabled(user.id, true)
    return HttpResponse.json({
      user,
      message: `MFA enabled for ${user.displayName}.`,
    })
  }),

  http.post('/api/identity/users', ({ request }) => saveInvitation(request)),
  http.patch('/api/identity/users/:id/invitation', ({ request, params }) => saveInvitation(request, String(params.id))),

  http.patch('/api/identity/users/:id', async ({ params, request }) => {
    const body = await request.json() as IdentityProfilePayload
    const { assignments, ...profile } = body
    if (assignments && !assignments.length) return HttpResponse.json({ message: String(i18n.t('users.requiredCompany')) }, { status: 400 })
    const companyCodes = assignments?.map(a => identityCompanies.find(c => c.id === a.companyId)?.code)
    if (companyCodes?.some(code => !code)) return HttpResponse.json({ message: 'Invalid company.' }, { status: 400 })
    const token = useAuthStore.getState().accessToken
    const activeCode = identityCompanies.find(company => company.id === useCompanyStore.getState().companyId)?.code
    const placementCompanyId = profile.placementCompanyId ?? (token?.startsWith('backend_') ? (await directoryCompanyIds(token)).items.find(company => company.code === activeCode || company.id === useCompanyStore.getState().companyId)?.id : undefined)
    const needsPlacementScope =
      profile.departmentId !== undefined ||
      profile.positionId !== undefined ||
      profile.roleIds !== undefined

    if (
      token?.startsWith('backend_') &&
      needsPlacementScope &&
      !placementCompanyId
    ) {
      return HttpResponse.json(
        { message: String(i18n.t('org.accessDenied')) },
        { status: 403 }
      )
    }
    const response = await fetch(bypass('/api/identity/users/' + encodeURIComponent(String(params.id)) + new URL(request.url).search, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: request.headers.get('Authorization') || '' },
      body: JSON.stringify({
        ...profile,
        ...(assignments ? { companyCodes } : {}),
        ...(needsPlacementScope ? { placementCompanyId } : {}),
      }),
    }))
    if (!response.ok) {
      const failure = await response.json().catch(() => null) as { message?: string } | null
      if (failure?.message === 'users.profileConflict' || failure?.message === 'users.profileVersionRequired' || failure?.message === 'users.requiredCompany') return HttpResponse.json({ message: String(i18n.t(failure.message)) }, { status: response.status })
      return HttpResponse.json({
        message: response.status === 403
          ? 'You do not have permission to edit this account or its access.'
          : response.status === 401 ? 'Sign in with email OTP before editing.' : 'Unable to save profile.'
      }, { status: response.status })
    }
    const user = await response.json() as IdentityUser
    const existing = identityUsers.find(item => item.id === user.id)
    if (existing) Object.assign(existing, user)
    updateMockAuthUser(user.id, { email: user.email, name: user.displayName })
    return HttpResponse.json(user)
  }),

  http.get('/api/identity/companies', () => {
    return HttpResponse.json({ items: identityCompanies.map(withMemberCount) })
  }),

  http.get('/api/identity/companies/:id', async ({ params }) => {
    let saved: SavedDirectory | undefined
    try { saved = await loadSavedDirectory(String(params.id)) } catch (error) { return HttpResponse.json({ message: error instanceof ApiError ? error.message : String(i18n.t('users.errLoad')) }, { status: error instanceof ApiError ? error.status : 500 }) }
    const company = identityCompanies.find((item) => item.id === params.id)
    if (!company) {
      return HttpResponse.json({ message: 'Company not found.' }, { status: 404 })
    }

    const members = identityMemberships
      .filter((item) => item.companyId === company.id && (!saved || saved.memberships.some(membership => membership.id === item.id)))
      .map((item) => {
        const user = identityUsers.find((entry) => entry.id === item.userId)
        return {
          membershipId: item.id,
          userId: item.userId,
          displayName: user?.displayName ?? item.userId,
          email: user?.email ?? '—',
          userStatus: user?.status ?? 'disabled',
          isPrimary: item.isPrimary,
          status: item.status,
          organizationName:
            item.organizationDeleted ? String(i18n.t('users.removedDepartment')) : item.organizationName ?? identityOrganizations.find((org) => org.id === item.organizationId)?.name ?? null,
          positionName:
            item.positionDeleted ? String(i18n.t('users.removedPosition')) : item.positionName ?? identityPositions.find((position) => position.id === item.positionId)?.name ?? null,
        }
      })

    return HttpResponse.json({
      company: withMemberCount(company),
      members,
    })
  }),

  http.post('/api/identity/companies', async ({ request }) => {
    const body = (await request.json()) as { code?: string; name?: string }
    const code = body.code?.trim().toUpperCase() ?? ''
    const name = body.name?.trim() ?? ''

    if (!code || !name) {
      return HttpResponse.json({ message: 'Code and name are required.' }, { status: 400 })
    }

    if (identityCompanies.some((item) => item.merchantId === DEMO_MERCHANT_ID && item.code === code)) {
      return HttpResponse.json({ message: 'A company with this code already exists.' }, { status: 409 })
    }

    const company: CompanyRecord = {
      id: createId('company'),
      merchantId: DEMO_MERCHANT_ID,
      code,
      name,
      status: 'active',
      createdAt: new Date().toISOString(),
    }
    identityCompanies.push(company)
    return HttpResponse.json(withMemberCount(company), { status: 201 })
  }),

  http.patch('/api/identity/companies/:id', async ({ params, request }) => {
    const company = identityCompanies.find((item) => item.id === params.id)
    if (!company) {
      return HttpResponse.json({ message: 'Company not found.' }, { status: 404 })
    }

    const body = (await request.json()) as {
      name?: string
      status?: CompanyRecord['status']
    }

    if (body.name !== undefined) {
      const name = body.name.trim()
      if (!name) {
        return HttpResponse.json({ message: 'Name is required.' }, { status: 400 })
      }
      company.name = name
    }

    if (body.status !== undefined) {
      company.status = body.status
    }

    return HttpResponse.json(withMemberCount(company))
  }),

  http.get('/api/identity/memberships', async ({ request }) => {
    let saved: SavedDirectory | undefined
    try { saved = await loadSavedDirectory(new URL(request.url).searchParams.get('companyId') || undefined) } catch (error) { return HttpResponse.json({ message: error instanceof ApiError ? error.message : String(i18n.t('users.errLoad')) }, { status: error instanceof ApiError ? error.status : 500 }) }
    const ownerIds = new Set(identityUsers.filter(u => u.isOwner).map(u => u.id))
    return HttpResponse.json({ items: identityMemberships.filter(m => !saved || saved.memberships.some(item => item.id === m.id) || (useAuthStore.getState().user?.isOwner && identityUsers.some(user => user.id === m.userId && user.status === 'draft') && m.companyId === useCompanyStore.getState().companyId)).filter(m => directoryActor(request)?.isOwner || !ownerIds.has(m.userId)) })
  }),

  http.post('/api/identity/memberships', async ({ request }) => {
    const body = (await request.json()) as {
      userId?: string
      companyId?: string | null
      organizationId?: string | null
      positionId?: string | null
      isPrimary?: boolean
      validFrom?: string
    }

    const userId = body.userId ?? ''
    if (!identityUsers.some((user) => user.id === userId)) {
      return HttpResponse.json({ message: 'User not found.' }, { status: 400 })
    }

    if (body.companyId && !identityCompanies.some((company) => company.id === body.companyId && company.merchantId === DEMO_MERCHANT_ID)) {
      return HttpResponse.json({ message: 'Company not found in merchant.' }, { status: 400 })
    }

    if (
      body.organizationId &&
      !identityOrganizations.some((org) => org.id === body.organizationId && org.merchantId === DEMO_MERCHANT_ID)
    ) {
      return HttpResponse.json({ message: 'Organization not found in merchant.' }, { status: 400 })
    }

    if (
      body.positionId &&
      !identityPositions.some((position) => position.id === body.positionId && position.merchantId === DEMO_MERCHANT_ID)
    ) {
      return HttpResponse.json({ message: 'Position not found in merchant.' }, { status: 400 })
    }

    const isPrimary = Boolean(body.isPrimary)
    if (isPrimary) {
      for (const membership of identityMemberships) {
        if (membership.userId === userId && membership.status === 'active' && membership.isPrimary) {
          membership.isPrimary = false
        }
      }
    }

    const membership: MembershipRecord = {
      id: createId('mem'),
      merchantId: DEMO_MERCHANT_ID,
      userId,
      companyId: body.companyId ?? null,
      organizationId: body.organizationId ?? null,
      positionId: body.positionId ?? null,
      isPrimary,
      status: 'active',
      validFrom: body.validFrom ?? new Date().toISOString().slice(0, 10),
      validTo: null,
    }

    identityMemberships.push(membership)
    return HttpResponse.json(membership, { status: 201 })
  }),

  http.patch('/api/identity/memberships/:id', async ({ params, request }) => {
    const membership = identityMemberships.find((item) => item.id === params.id)
    if (!membership) {
      return HttpResponse.json({ message: 'Membership not found.' }, { status: 404 })
    }

    const body = (await request.json()) as Partial<
      Pick<MembershipRecord, 'status' | 'isPrimary' | 'validTo'>
    >

    if (body.isPrimary === true) {
      for (const item of identityMemberships) {
        if (item.userId === membership.userId && item.status === 'active' && item.id !== membership.id) {
          item.isPrimary = false
        }
      }
      membership.isPrimary = true
    }

    if (body.isPrimary === false) {
      membership.isPrimary = false
    }

    if (body.status !== undefined) {
      membership.status = body.status
      if (body.status === 'ended' && !membership.validTo) {
        membership.validTo = new Date().toISOString().slice(0, 10)
      }
    }

    if (body.validTo !== undefined) {
      membership.validTo = body.validTo
    }

    return HttpResponse.json(membership)
  }),
]
