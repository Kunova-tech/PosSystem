import { apiRequest, ApiError } from '@/services/httpClient'

export type RoleTemplateUpdate = {
  permissionIds: string[]
  mode: 'TEMPLATE_ONLY' | 'SELECTED' | 'ALL'
  membershipIds: string[]
}

export type RoleTemplatePreview = {
  members: Record<string, { added: string[]; removed: string[]; reason: string | null }>
  token: string
}

export type RoleTemplateSyncCandidate = {
  membershipId: string
  name: string
  department: string | null
  position: string | null
  levelRank: number | null
}

export type RoleTemplateAssignmentCandidate = RoleTemplateSyncCandidate & {
  currentTemplateId: string | null
  alreadyAssigned: boolean
  selectable: boolean
  reason: string | null
}

export type RoleTemplateAssignmentPreview = {
  members: Record<string, { currentTemplateId: string | null; change: RoleTemplatePreview['members'][string] }>
  token: string
}

export function fetchAssignmentCandidates(entityId: string, templateId: string, search: string, offset: number, signal: AbortSignal) {
  const params = new URLSearchParams({ search, offset: String(offset), limit: '50' })
  return apiRequest<RoleTemplateAssignmentCandidate[]>(`${entityTemplatePath(entityId, templateId)}/assignment-candidates?${params}`, {
    auth: true, cache: 'no-store', signal,
  })
}

export function previewTemplateAssignments(entityId: string, templateId: string, membershipIds: string[]) {
  return apiRequest<RoleTemplateAssignmentPreview>(`${entityTemplatePath(entityId, templateId)}/assignments/preview`, {
    auth: true, method: 'POST', body: { membershipIds },
  })
}

export function saveTemplateAssignments(entityId: string, templateId: string, preview: RoleTemplateAssignmentPreview) {
  return apiRequest<Record<string, string>>(`${entityTemplatePath(entityId, templateId)}/assignments`, {
    auth: true, method: 'POST', body: preview,
  })
}

function entityTemplatePath(entityId: string, templateId: string) {
  return `/api/identity/entities/${encodeURIComponent(entityId)}/role-templates/${encodeURIComponent(templateId)}`
}

export function fetchRoleTemplateSyncCandidates(entityId: string, templateId: string, offset: number, signal: AbortSignal) {
  return apiRequest<RoleTemplateSyncCandidate[]>(`${entityTemplatePath(entityId, templateId)}/sync-candidates?offset=${offset}`, {
    auth: true, cache: 'no-store', signal,
  })
}

export function previewRoleTemplateUpdate(entityId: string, templateId: string, update: RoleTemplateUpdate) {
  return apiRequest<RoleTemplatePreview>(`${entityTemplatePath(entityId, templateId)}/preview`, {
    auth: true, method: 'POST', body: update,
  })
}

export function saveRoleTemplateUpdate(entityId: string, templateId: string, update: RoleTemplateUpdate, preview: RoleTemplatePreview) {
  return apiRequest<{ templateSaved: boolean; members: Record<string, string> }>(entityTemplatePath(entityId, templateId), {
    auth: true, method: 'PUT', body: { update, preview },
  })
}

export type EntityRoleTemplate = {
  id: string
  name: string
  status: 'enabled' | 'disabled'
  permissionIds: string[]
  peopleCount: number
}

export function fetchEntityRoleTemplates(entityId: string, signal?: AbortSignal) {
  return apiRequest<EntityRoleTemplate[]>(`/api/identity/entities/${encodeURIComponent(entityId)}/role-templates`, {
    auth: true, cache: 'no-store', signal,
  })
}

export function createEntityRoleTemplate(entityId: string, body: { name: string; permissionIds: string[] }) {
  return apiRequest<{ templateId: string }>(
    `/api/identity/entities/${encodeURIComponent(entityId)}/role-templates`,
    { auth: true, method: 'POST', body },
  )
}

export function renameEntityRoleTemplate(entityId: string, templateId: string, name: string, expectedName: string) {
  return apiRequest<{ name: string }>(
    `/api/identity/entities/${encodeURIComponent(entityId)}/role-templates/${encodeURIComponent(templateId)}/name`,
    { auth: true, method: 'PATCH', body: { name, expectedName } },
  )
}

export function deleteEntityRoleTemplate(entityId: string, templateId: string) {
  return apiRequest<void>(
    `/api/identity/entities/${encodeURIComponent(entityId)}/role-templates/${encodeURIComponent(templateId)}`,
    { auth: true, method: 'DELETE' },
  )
}

export function updateEntityRoleTemplateStatus(entityId: string, templateId: string, status: EntityRoleTemplate['status']) {
  return apiRequest<void>(
    `/api/identity/entities/${encodeURIComponent(entityId)}/role-templates/${encodeURIComponent(templateId)}/status`,
    { auth: true, method: 'PATCH', body: { status } },
  )
}

export function fetchEntityMemberPermissions(entityId: string, membershipId: string, signal?: AbortSignal) {
  return apiRequest<{ permissionIds: string[]; template: { id: string; name: string } | null }>(
    `/api/identity/entities/${encodeURIComponent(entityId)}/memberships/${encodeURIComponent(membershipId)}/permissions`,
    { auth: true, cache: 'no-store', signal },
  )
}

export type MemberPermissionAccess = {
  permissionIds: string[]
  template: { id: string; name: string } | null
}

export type MemberPermissionUpdate = { templateId: string | null; permissionIds: string[] }
export type MemberPermissionPreview = {
  change: RoleTemplatePreview['members'][string]
  currentTemplateId: string | null
  token: string
}

export function previewMemberPermissionUpdate(entityId: string, membershipId: string, update: MemberPermissionUpdate) {
  return apiRequest<MemberPermissionPreview>(
    `/api/identity/entities/${encodeURIComponent(entityId)}/memberships/${encodeURIComponent(membershipId)}/permission-update/preview`,
    { auth: true, method: 'POST', body: update },
  )
}

export function saveMemberPermissionUpdate(entityId: string, membershipId: string, update: MemberPermissionUpdate, preview: MemberPermissionPreview) {
  return apiRequest<void>(
    `/api/identity/entities/${encodeURIComponent(entityId)}/memberships/${encodeURIComponent(membershipId)}/permission-update`,
    { auth: true, method: 'PUT', body: { update, preview } },
  )
}

export function fetchUserMemberPermissions(entityId: string, userId: string, signal?: AbortSignal) {
  return apiRequest<{ membershipId: string; access: MemberPermissionAccess; positionName: string | null; levelRank: number | null }>(
    `/api/identity/entities/${encodeURIComponent(entityId)}/users/${encodeURIComponent(userId)}/member-permissions`,
    { auth: true, cache: 'no-store', signal },
  )
}

export function saveEntityMemberPermissions(entityId: string, membershipId: string, permissionIds: string[]) {
  return apiRequest<void>(
    `/api/identity/entities/${encodeURIComponent(entityId)}/memberships/${encodeURIComponent(membershipId)}/permissions`,
    { auth: true, method: 'PUT', body: { permissionIds } },
  )
}
import { i18n } from '@/i18n'
import { useCompanyStore } from '@/stores/companyStore'
import { useAuthStore } from '@/stores/authStore'
import type {
  InvitationPayload,
  InvitationOptions,
  CompanyOption,
  CompanyRecord,
  IdentityProfilePayload,
  IdentityUser,
  MembershipRecord,
  OrganizationNode,
  PositionRecord,
} from '@/modules/core/identity/types/identity'

export async function fetchIdentityMeta() {
  return apiRequest<{ merchantId: string; companies: CompanyOption[] }>('/api/identity/meta', {
    auth: true,
  })
}

export type CompanyListItem = CompanyRecord & { memberCount: number }

export type CompanyMember = {
  membershipId: string
  userId: string
  displayName: string
  email: string
  userStatus: IdentityUser['status']
  isPrimary: boolean
  status: MembershipRecord['status']
  organizationName: string | null
  positionName: string | null
}

export async function fetchCompanies(signal?: AbortSignal) {
  return apiRequest<{ items: CompanyListItem[] }>('/api/identity/companies', { auth: true, signal })
}

export async function fetchAccessibleCompanies() {
  return apiRequest<{ items: CompanyListItem[] }>('/api/identity/accessible-companies', { auth: true, cache: 'no-store' })
}

export type AccessibleEntities = {
  groups: { id: string; name: string; companyIds: string[] }[]
  companies: { id: string; code: string; name: string; requireMfa?: boolean }[]
}

export function fetchAccessibleEntities(signal?: AbortSignal) {
  return apiRequest<AccessibleEntities>('/api/identity/accessible-entities', {
    auth: true, cache: 'no-store', signal,
  })
}

export async function fetchInvitationTargets(signal?: AbortSignal) {
  const [{ groups, companies }, permissionsByEntity] = await Promise.all([
    fetchAccessibleEntities(signal),
    apiRequest<Record<string, string[]>>('/api/identity/entities/permissions/effective', {
      auth: true, cache: 'no-store', signal,
    }),
  ])
  const candidates = [
    ...groups.map(group => ({ ...group, requireMfa: false, kind: 'group' as const })),
    ...companies.map(company => ({ ...company, requireMfa: company.requireMfa === true, kind: 'company' as const })),
  ]
  return candidates.filter(target =>
    permissionsByEntity[target.id]?.includes('identity.employees.create') === true,
  ).map(target => ({
    ...target,
    canRequireMfa: permissionsByEntity[target.id]?.includes('identity.employees.mfa.require') === true,
  }))
}

export function sendScopedInvitation(payload: {
  email: string
  fullName: string
  entityIds: string[]
  requireMfa: boolean
  language: string
  personalMessage: string
  departmentId?: string
  positionId?: string
  placementCompanyId?: string
  permissionAssignments?: { entityId: string; templateId: string | null; permissionIds: string[]; departmentId?: string; positionId?: string }[]
}) {
  return identityWrite<{ userId: string }>('/api/identity/invitations', {
    method: 'POST', auth: true, body: payload,
  })
}

export function checkInvitationEmail(email: string, entityIds: string[], signal?: AbortSignal) {
  return apiRequest<{ inUse: boolean }>('/api/identity/invitations/email-check', {
    method: 'POST', auth: true, body: { email, entityIds }, signal,
  })
}

export type ScopedEmployee = {
  id: string
  displayName: string
  email: string
  status: 'active' | 'disabled' | 'invited'
  signInMethod?: IdentityUser['signInMethod']
  mfaEnabled?: boolean | null
  createdAt?: string | null
  createdBy?: string | null
  positionName?: string | null
}

export function fetchScopedEmployees(kind: 'group' | 'company', id: string, signal?: AbortSignal) {
  const collection = kind === 'group' ? 'groups' : 'companies'
  return apiRequest<{ items: ScopedEmployee[] }>(
    `/api/identity/${collection}/${encodeURIComponent(id)}/employees`,
    { auth: true, cache: 'no-store', signal },
  )
}

export function updateScopedEmployeeStatus(kind: 'group' | 'company', entityId: string, userId: string, status: 'active' | 'disabled') {
  return apiRequest<void>(scopedMemberPath(kind, entityId, userId), {
    method: 'PATCH', auth: true, body: { status },
  })
}

function scopedMemberPath(kind: 'group' | 'company', entityId: string, userId: string) {
  const collection = kind === 'group' ? 'groups' : 'companies'
  return `/api/identity/${collection}/${encodeURIComponent(entityId)}/members/${encodeURIComponent(userId)}`
}

export async function fetchCompany(id: string) {
  return apiRequest<{ company: CompanyListItem; members: CompanyMember[] }>(
    `/api/identity/companies/${id}`,
    { auth: true },
  )
}

export async function createCompany(payload: { code: string; name: string }) {
  return apiRequest<CompanyListItem>('/api/identity/companies', {
    method: 'POST',
    auth: true,
    body: payload,
  })
}

export async function updateCompany(
  id: string,
  payload: Partial<Pick<CompanyRecord, 'name' | 'status'>>,
) {
  return apiRequest<CompanyListItem>(`/api/identity/companies/${id}`, {
    method: 'PATCH',
    auth: true,
    body: payload,
  })
}

export type MembershipWithLabels = Omit<MembershipRecord, 'merchantId'> & {
  merchantId?: string
  companyName: string | null
  organizationName: string | null
  positionName: string | null
}

export async function fetchUsers(signal?: AbortSignal) {
  return apiRequest<{ items: IdentityUser[] }>('/api/identity/users?companyId=' + encodeURIComponent(useCompanyStore.getState().companyId), { auth: true, cache: 'no-store', signal })
}

export async function fetchCompanyDirectory(companyId: string, signal?: AbortSignal, userId?: string) {
  const [directory, catalog] = await Promise.all([
    apiRequest<{
      users: IdentityUser[]
      canEditProfile?: boolean | null
      memberships: {
        id: string; userId: string; companyCode: string; status: MembershipRecord['status']
        validFrom: string; validTo: string | null; departmentId: string | null; positionId: string | null
        departmentName: string | null; positionName: string | null
        departmentDeleted: boolean; positionDeleted: boolean; departmentInactive: boolean; positionInactive: boolean
      }[]
    }>(`/api/identity/directory?companyId=${encodeURIComponent(companyId)}${userId ? "&userId=" + encodeURIComponent(userId) : ""}`,
      { auth: true, cache: 'no-store', signal }),
    fetchAccessibleEntities(signal),
  ])
  const memberships: MembershipWithLabels[] = directory.memberships.flatMap(item => {
    const company = catalog.companies.find(candidate => candidate.code === item.companyCode)
    return company ? [{
      id: item.id, userId: item.userId, companyId: company.id, companyName: company.name,
      organizationId: item.departmentId, positionId: item.positionId,
      organizationName: item.departmentName, positionName: item.positionName,
      organizationDeleted: item.departmentDeleted, positionDeleted: item.positionDeleted,
      organizationInactive: item.departmentInactive, positionInactive: item.positionInactive,
      status: item.status, validFrom: item.validFrom, validTo: item.validTo, isPrimary: false,
    }] : []
  })
  return { users: directory.users, memberships, canEditProfile: directory.canEditProfile }
}

export async function fetchUser(id: string, signal?: AbortSignal) {
  if (useAuthStore.getState().accessToken?.startsWith('backend_')) {
    const companyId = await resolveRoleCompanyId(useCompanyStore.getState().companyId, signal)
    const { users, memberships, canEditProfile } = await fetchCompanyDirectory(companyId, signal, id)
    const user = users.find(item => item.id === id)
    if (!user) throw new ApiError(String(i18n.t('users.errLoadUser')), 404)
    return { user, memberships, canEditProfile }
  }
  return apiRequest<{ user: IdentityUser; memberships: MembershipWithLabels[]; canEditProfile?: boolean | null }>(
    `/api/identity/users/${id}?companyId=${encodeURIComponent(useCompanyStore.getState().companyId)}`,
    { auth: true, cache: 'no-store', signal },
  )
}

export async function fetchInvitationOptions(signal?: AbortSignal) {
  return apiRequest<InvitationOptions>('/api/identity/invitation-options', { auth: true, signal })
}

function groupEmployeeProfilePath(groupId: string, userId: string) {
  return `/api/identity/groups/${encodeURIComponent(groupId)}/employees/${encodeURIComponent(userId)}/profile`
}

export function fetchGroupEmployeeProfile(groupId: string, userId: string, signal?: AbortSignal) {
  return apiRequest<{
    user: IdentityUser
    canEditProfile: boolean
    placement: { departmentId: string | null; positionId: string | null; departmentName: string | null; positionName: string | null }
    placementOptions: {
      departments: { id: string; name: string; positions: { id: string; name: string; levelRank: number | null }[] }[]
      groupPositions: { id: string; name: string; levelRank: number | null }[]
    } | null
  }>(groupEmployeeProfilePath(groupId, userId), {
    auth: true, cache: 'no-store', signal,
  })
}

export async function updateGroupEmployeeProfile(groupId: string, userId: string, profile: {
  fullName?: string; phone?: string; version: number | undefined
  placement?: { departmentId: string | null; positionId: string | null }
}) {
  try {
    return await identityWrite<IdentityUser>(groupEmployeeProfilePath(groupId, userId), {
      auth: true, method: 'PATCH', body: profile,
    })
  } catch (error) {
    if (error instanceof ApiError && error.status === 409 && error.message === 'users.profileConflict') {
      throw new ApiError(String(i18n.t('users.profileConflict')), 409)
    }
    throw error
  }
}

export async function createUser(payload: InvitationPayload) {
  return apiRequest<IdentityUser>('/api/identity/users', { method: 'POST', auth: true, body: payload })
}

export async function updateUser(id: string, payload: IdentityProfilePayload, companyId?: string) {
  const scope = companyId ? `?companyId=${encodeURIComponent(companyId)}` : ''
  return identityWrite<IdentityUser>(`/api/identity/users/${id}${scope}`, {
    method: 'PATCH',
    auth: true,
    body: payload,
  })
}

export function updateCompanyEmployeeAssignment(userId: string, companyId: string, placement: {
  version: number | undefined; departmentId: string; positionId: string
}) {
  return updateUser(userId, { ...placement, placementCompanyId: companyId }, companyId)
}

export type EmployeeEntityAccessItem = {
  entityId: string
  entityType: 'group' | 'company'
  name: string
  selected: boolean
  employeeStatus: 'active' | 'disabled' | null
  canUpdate: boolean
}

export type EmployeeEntityAccess = {
  userId: string
  items: EmployeeEntityAccessItem[]
}

export function fetchEmployeeEntityAccess(userId: string, signal?: AbortSignal) {
  return apiRequest<EmployeeEntityAccess>(
    `/api/identity/users/${encodeURIComponent(userId)}/entity-access`,
    { auth: true, cache: 'no-store', signal },
  )
}

export function fetchEmployeeAccessSummary(entityId: string, userIds: string[], signal?: AbortSignal) {
  return apiRequest<Record<string, { entityId: string; entityType: 'group' | 'company'; name: string }[]>>(
    `/api/identity/entities/${encodeURIComponent(entityId)}/employees/access-summary`,
    { method: 'POST', auth: true, cache: 'no-store', body: { userIds }, signal },
  )
}

export function updateEmployeeEntityAccess(
  userId: string, addEntityIds: string[], removeEntityIds: string[],
  placements: { entityId: string; departmentId: string | null; positionId: string | null }[] = [],
) {
  return identityWrite<void>(
    `/api/identity/users/${encodeURIComponent(userId)}/entity-access`,
    { method: 'PATCH', auth: true, body: { addEntityIds, removeEntityIds, placements } },
  )
}

async function identityWrite<T>(path: string, options: Parameters<typeof apiRequest<T>>[1]) {
  try { return await apiRequest<T>(path, options) }
  catch (error) {
    if (error instanceof ApiError && /^(org|users)\./.test(error.message))
      throw new ApiError(String(i18n.t(error.message)), error.status, error.retryAfter)
    throw error
  }
}

export async function deleteUser(id: string, entityId?: string) {
  const scope = entityId ? `?entityId=${encodeURIComponent(entityId)}` : ''
  return deleteEmployees(`/api/identity/users/${encodeURIComponent(id)}${scope}`, { method: 'DELETE' })
}

export async function deleteUsers(userIds: string[]) {
  return deleteEmployees('/api/identity/users/bulk-delete', { method: 'POST', body: { userIds } })
}

async function deleteEmployees(path: string, options: Parameters<typeof apiRequest<void>>[1]) {
  try { return await apiRequest<void>(path, { ...options, auth: true }) }
  catch (error) {
    if (error instanceof ApiError && error.message.startsWith('users.')) throw new ApiError(String(i18n.t(error.message)), error.status, error.retryAfter)
    throw error
  }
}

export async function disableUserMfa(id: string, code: string) {
  return apiRequest<{ user: IdentityUser; message: string }>(`/api/identity/users/${id}/mfa/disable`, {
    method: 'POST',
    auth: true,
    body: { code },
  })
}

export async function enableUserMfa(id: string, code: string) {
  return apiRequest<{ user: IdentityUser; message: string }>(`/api/identity/users/${id}/mfa/enable`, {
    method: 'POST',
    auth: true,
    body: { code },
  })
}

export async function changeOwnPassword(payload: {
  currentPassword: string
  newPassword: string
}) {
  return apiRequest<{ message: string }>('/api/auth/password/change', {
    method: 'POST',
    auth: true,
    csrf: true,
    body: payload,
  })
}

export async function fetchOrganizations(companyId?: string) {
  return apiRequest<{ items: OrganizationNode[] }>('/api/identity/organizations' + (companyId ? '?companyId=' + encodeURIComponent(companyId) : ''), { auth: true })
}

export async function createOrganization(payload: {
  managerPositionId?: string | null
  status?: OrganizationNode['status']
  companyId?: string
  parentId?: string | null
  code?: string
  name: string
  type?: OrganizationNode['type']
}) {
  return apiRequest<OrganizationNode>('/api/identity/organizations', {
    method: 'POST',
    auth: true,
    body: payload,
  })
}

export async function updateOrganization(
  id: string,
  payload: Partial<Pick<OrganizationNode, 'name' | 'status' | 'parentId' | 'type' | 'managerPositionId'>>,
) {
  return apiRequest<OrganizationNode>(`/api/identity/organizations/${id}`, {
    method: 'PATCH',
    auth: true,
    body: payload,
  })
}

export async function deleteOrganization(id: string) {
  return apiRequest<void>(`/api/identity/organizations/${id}`, {
    method: 'DELETE',
    auth: true,
  })
}

export async function fetchPositions(companyId?: string) {
  return apiRequest<{ items: PositionRecord[] }>('/api/identity/positions' + (companyId ? '?companyId=' + encodeURIComponent(companyId) : ''), { auth: true })
}

export async function createPosition(payload: {
  level?: PositionRecord['level']
  companyId?: string
  organizationId?: string | null
  code?: string
  name: string
  description?: string
}) {
  return apiRequest<PositionRecord>('/api/identity/positions', {
    method: 'POST',
    auth: true,
    body: payload,
  })
}

export async function updatePosition(
  id: string,
  payload: Partial<Pick<PositionRecord, 'name' | 'description' | 'status' | 'organizationId' | 'level'>>,
) {
  return apiRequest<PositionRecord>(`/api/identity/positions/${id}`, {
    method: 'PATCH',
    auth: true,
    body: payload,
  })
}

export async function deletePosition(id: string) {
  return apiRequest<void>(`/api/identity/positions/${id}`, { method: 'DELETE', auth: true })
}

export async function fetchMemberships(signal?: AbortSignal) {
  return apiRequest<{ items: MembershipRecord[] }>('/api/identity/memberships?companyId=' + encodeURIComponent(useCompanyStore.getState().companyId), { auth: true, cache: 'no-store', signal })
}

export async function createMembership(payload: {
  userId: string
  companyId?: string | null
  organizationId?: string | null
  positionId?: string | null
  isPrimary?: boolean
  validFrom?: string
}) {
  return apiRequest<MembershipRecord>('/api/identity/memberships', {
    method: 'POST',
    auth: true,
    body: payload,
  })
}

export async function updateMembership(
  id: string,
  payload: Partial<Pick<MembershipRecord, 'status' | 'isPrimary' | 'validTo'>>,
) {
  return apiRequest<MembershipRecord>(`/api/identity/memberships/${id}`, {
    method: 'PATCH',
    auth: true,
    body: payload,
  })
}

export async function updateInvitation(id: string, payload: InvitationPayload) {
  return apiRequest<IdentityUser>(`/api/identity/users/${id}/invitation`, {
    method: 'PATCH', auth: true, body: payload,
  })
}

// Sidebar IDs may still refer to the mock catalog; backend roles use database UUIDs.
export async function resolveRoleCompanyId(companyId: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  // UUIDs already identify backend entities. Each consuming API authorizes them.
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(companyId)) {
    return companyId.toLowerCase()
  }
  const result = await apiRequest<{
    items: { id: string; code: string }[]
  }>('/api/identity/organization-companies', { auth: true, cache: 'no-store', signal })
  const direct = result.items.find(company => company.id === companyId)
  if (direct) return direct.id
  const catalog = await fetchCompanies(signal)
  const code = catalog.items.find(company => company.id === companyId)?.code
  const company = result.items.find(company => company.code === code)
  if (!company) throw new ApiError(String(i18n.t('org.accessDenied')), 403)
  return company.id
}

export type EmployeeMfaRequirement = { required: boolean; policyRequired: boolean; canRequire: boolean }
export function fetchEmployeeMfaRequirement(entityId: string, userId: string, signal?: AbortSignal) {
  return apiRequest<EmployeeMfaRequirement>(
    `/api/identity/entities/${encodeURIComponent(entityId)}/employees/${encodeURIComponent(userId)}/mfa-requirement`,
    { auth: true, cache: 'no-store', signal },
  )
}
export function enableEmployeeMfaRequirement(entityId: string, userId: string) {
  return apiRequest<EmployeeMfaRequirement>(
    `/api/identity/entities/${encodeURIComponent(entityId)}/employees/${encodeURIComponent(userId)}/mfa-requirement`,
    { method: 'POST', auth: true },
  )
}
