import { i18n } from '@/i18n'
import { apiRequest, ApiError } from '@/services/httpClient'
import { fetchCompanies } from './identityService'
import type { OrganizationNode, PositionRecord } from '../types/identity'

export type DatabaseDepartment = Omit<OrganizationNode, 'code' | 'merchantId'> & { version: number }
export type DatabasePosition = Omit<PositionRecord, 'code' | 'description' | 'merchantId'> & { version: number; employeeCount: number; assignmentCount: number; levelRank: number | null; reportsToPositionId: string | null }
type DepartmentInput = { name: string; status?: OrganizationNode['status']; parentId?: string | null; managerPositionId?: string | null }
type PositionInput = { name: string; organizationId: string | null; levelRank: number; reportsToPositionId?: string | null; managedDepartmentIds?: string[]; managedDepartmentVersions?: Record<string, number> }

async function request<T>(path: string, options: Parameters<typeof apiRequest<T>>[1] = {}) {
  try {
    return await apiRequest<T>(path, { ...options, auth: true, cache: 'no-store' })
  } catch (error) {
    if (error instanceof ApiError && error.message.startsWith('org.')) throw new ApiError(String(i18n.t(error.message)), error.status, error.retryAfter)
    throw error
  }
}

export async function fetchOrganizationAccess(companyId: string, signal?: AbortSignal) {
  const result = await request<{
    items: ({
      id: string
      code: string
      name: string
    } & OrganizationCapabilities)[]
  }>('/api/identity/organization-companies', { signal })
  let company = result.items.find(item => item.id === companyId)
  if (!company) {
    // The existing company switcher still uses mock catalog IDs; match through its stable company code.
    const directory = await fetchCompanies(signal)
    const code = directory.items.find(item => item.id === companyId)?.code
    company = result.items.find(item => item.code === code)
  }
  if (!company) throw new ApiError(String(i18n.t('org.accessDenied')), 403)
  return company
}

export async function fetchOrganizationStructure(companyId: string, signal?: AbortSignal) {
  const company = await fetchOrganizationAccess(companyId, signal)
  if (!company.canRead) throw new ApiError(String(i18n.t('org.permissionDenied')), 403)
  const query = '?companyId=' + encodeURIComponent(company.id)
  const [departments, positions] = await Promise.all([
    request<{
      items: DatabaseDepartment[]
    } & OrganizationCapabilities>(
      '/api/identity/organizations' + query,
      { signal },
    ),
    request<{ items: DatabasePosition[] }>('/api/identity/positions' + query + '&date=' + new Date().toLocaleDateString('en-CA'), { signal }),
  ])
  return {
    companyId: company.id,
    departments: departments.items,
    positions: positions.items,
    canRead: departments.canRead,
    canCreate: departments.canCreate,
    canUpdate: departments.canUpdate,
    canDelete: departments.canDelete,
  }
}

export async function fetchGroupOrganizationAccess(groupId: string, signal?: AbortSignal) {
  const { permissions } = await request<{ permissions: string[] }>(
    '/api/identity/entities/' + encodeURIComponent(groupId) + '/permissions/effective', { signal },
  )
  const canRead = permissions.includes('organization.read')
  return {
    canRead,
    canCreate: canRead && permissions.includes('organization.create'),
    canUpdate: canRead && permissions.includes('organization.update'),
    canDelete: canRead && permissions.includes('organization.delete'),
  }
}

export async function fetchGroupOrganizationStructure(groupId: string, signal?: AbortSignal) {
  const path = '/api/identity/groups/' + encodeURIComponent(groupId)
  const date = new Date().toLocaleDateString('en-CA')
  const [departments, positions, capabilities] = await Promise.all([
    request<{ items: DatabaseDepartment[] }>(path + '/organizations', { signal }),
    request<{ items: DatabasePosition[] }>(path + '/positions?date=' + encodeURIComponent(date), { signal }),
    fetchGroupOrganizationAccess(groupId, signal),
  ])
  return { ...capabilities, departments: departments.items, positions: positions.items }
}

export type PlacementPosition = { id: string; name: string; levelRank: number | null }
export type PlacementCatalog = {
  companyId: string
  departments: { id: string; name: string; parentId: string | null; positions: PlacementPosition[] }[]
  companyPositions: PlacementPosition[]
}

export function fetchEmployeePlacementOrganization(entityId: string, signal?: AbortSignal) {
  return request<PlacementCatalog>('/api/identity/employee-placement-organization?entityId=' + encodeURIComponent(entityId), { signal })
}

export async function fetchInvitationOrganization(companyId: string, signal?: AbortSignal) {
  const company = await fetchOrganizationAccess(companyId, signal)
  return request<PlacementCatalog>('/api/identity/invitation-organization?companyId=' + encodeURIComponent(company.id), { signal })
}

// Selected invitation targets already use database entity IDs, including Groups.
export function fetchInvitationEntityOrganization(entityId: string, signal?: AbortSignal) {
  return request<Awaited<ReturnType<typeof fetchInvitationOrganization>>>(
    '/api/identity/invitation-organization?companyId=' + encodeURIComponent(entityId), { signal },
  )
}

function organizationScopePath(groupId?: string) {
  return groupId ? '/api/identity/groups/' + encodeURIComponent(groupId) : '/api/identity'
}

export function updateOrganization(item: DatabaseDepartment, payload: Partial<DepartmentInput>, groupId?: string) {
  return request<DatabaseDepartment>(organizationScopePath(groupId) + '/organizations/' + item.id, { method: 'PATCH', body: { ...payload, version: item.version } })
}

export function updatePosition(item: DatabasePosition, payload: Partial<PositionInput> & { status?: PositionRecord['status'] }, groupId?: string) {
  return request<DatabasePosition>(organizationScopePath(groupId) + '/positions/' + item.id, { method: 'PATCH', body: { ...payload, version: item.version } })
}

export function createOrganizationBatch(companyId: string, payload: { departments?: DepartmentInput[]; positions?: PositionInput[] }, requestId: string, groupId?: string) {
  return request<{ departments: DatabaseDepartment[]; positions: DatabasePosition[]; departmentIds: string[]; positionIds: string[] }>(organizationScopePath(groupId) + '/organization-batches', { method: 'POST', body: { ...(!groupId ? { companyId } : {}), ...payload, requestId } })
}

export type DepartmentRemovalImpact = { employeeCount: number; groups: { key: string; departmentId: string; departmentName: string; positionId: string | null; positionName: string | null; employeeCount: number }[]; snapshot: string; canReassign: boolean; employees: { userId: string; name: string; departmentId: string; departmentName: string; positionId: string | null; positionName: string | null }[] }

export function fetchDepartmentRemovalImpact(item: DatabaseDepartment, signal?: AbortSignal, groupId?: string) {
  return request<DepartmentRemovalImpact>(organizationScopePath(groupId) + '/organizations/' + item.id + '/removal-impact', { signal })
}

export function fetchDepartmentDeactivationImpact(item: DatabaseDepartment, signal?: AbortSignal, groupId?: string) {
  return request<DepartmentRemovalImpact>(organizationScopePath(groupId) + '/organizations/' + item.id + '/deactivation-impact', { signal })
}

export function deactivateDepartmentWithEmployees(item: DatabaseDepartment, payload: {
  snapshot: string
  employeeMappings: { userId: string; departmentId: string | null; positionId: string }[]
  changes?: { name: string; parentId: string | null; managerPositionId: string | null }
}, groupId?: string) {
  return request<void>(organizationScopePath(groupId) + '/organizations/' + item.id + '/deactivate', {
    method: 'POST', body: { ...payload, version: item.version },
  })
}

export function removeDepartmentWithEmployees(item: DatabaseDepartment, payload: { mode: 'retain' | 'reassign'; employeeMappings: { userId: string; departmentId: string | null; positionId: string }[]; snapshot: string }, groupId?: string) {
  return request<void>(organizationScopePath(groupId) + '/organizations/' + item.id + '/remove', { method: 'POST', body: { ...payload, version: item.version } })
}

export function deleteOrganization(item: DatabaseDepartment) {
  return request<void>('/api/identity/organizations/' + item.id + '?version=' + item.version, { method: 'DELETE' })
}

export function deletePosition(item: DatabasePosition) {
  return request<void>('/api/identity/positions/' + item.id + '?version=' + item.version, { method: 'DELETE' })
}

export function deletePositions(companyId: string, positions: DatabasePosition[], groupId?: string) {
  return request<void>(organizationScopePath(groupId) + '/positions/bulk-delete', { method: 'POST', body: { companyId, items: positions.map(item => ({ id: item.id, version: item.version })) } })
}

export type GroupRemovalImpact = { departments: number; positions: number; employees: number; inactive: boolean }

function groupRemovalPath(groupId: string, kind: 'department' | 'position', id: string) {
  return organizationScopePath(groupId) + (kind === 'department' ? '/organizations/' : '/positions/') + encodeURIComponent(id)
}

export function fetchGroupRemovalImpact(groupId: string, kind: 'department' | 'position', id: string, signal?: AbortSignal) {
  return request<GroupRemovalImpact>(groupRemovalPath(groupId, kind, id) + '/removal-impact', { signal })
}

export function deleteGroupOrganizationItem(groupId: string, kind: 'department' | 'position', item: { id: string; version: number }) {
  return request<void>(groupRemovalPath(groupId, kind, item.id) + '?version=' + item.version, { method: 'DELETE' })
}

export type OrganizationCapabilities = {
  canRead: boolean
  canCreate: boolean
  canUpdate: boolean
  canDelete: boolean
}

export const emptyOrganizationCapabilities: OrganizationCapabilities = {
  canRead: false,
  canCreate: false,
  canUpdate: false,
  canDelete: false,
}
