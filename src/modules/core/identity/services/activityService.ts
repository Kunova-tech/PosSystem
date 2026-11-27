import { i18n } from '@/i18n'
import { apiRequest, ApiError } from '@/services/httpClient'
import { useAuthStore } from '@/stores/authStore'
import { fetchCompanies } from './identityService'
import type {
  ActivityAction,
  ActivityChange,
  ActivityEvent,
  ActivityFilterOptions,
  ActivityModule,
  ActivityPageResult,
  ActivityQuery,
  ActivityResult,
  ActivitySummary,
  ActivityScope,
} from '../types/activity'

type BackendSummary = {
  id: string
  scopeKind: 'merchant' | 'company' | 'group'
  companyId: string | null
  companyName: string | null
  groupId?: string | null
  groupName?: string | null
  actorId: string | null
  actorName: string | null
  action: string
  resourceType: string
  resourceId: string | null
  resourceName: string | null
  result: ActivityResult
  occurredAt: string
}

type BackendPage = {
  items: BackendSummary[]
  total: number
  page: number
  pageSize: number
}

type ActivityReferences = {
  templates: Record<string, string>
  permissions: Record<string, string>
  members: Record<string, string>
  roles: Record<string, string>
  departments: Record<string, string>
  positions: Record<string, string>
}

type BackendDetail = {
  summary: BackendSummary
  changes: Record<string, unknown>
  references?: Partial<ActivityReferences>
}

type BackendCompany = {
  id: string
  code: string
  name: string
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function requireBackendSession() {
  const token = useAuthStore.getState().accessToken

  // This only prevents accidental use of preview sessions.
  // Actual authentication and authorization remain on the backend.
  if (!token?.startsWith('backend_')) {
    throw new ApiError(
      String(i18n.t('activity.backendRequired')),
      401,
    )
  }

  return token
}

function checkSession(token: string, signal?: AbortSignal) {
  signal?.throwIfAborted()

  if (useAuthStore.getState().accessToken !== token) {
    throw new DOMException('Activity session changed', 'AbortError')
  }
}

async function scopeParams(
  scope: ActivityScope,
  signal?: AbortSignal,
): Promise<URLSearchParams> {
  const token = requireBackendSession()
  signal?.throwIfAborted()

  if (scope.scopeKind === 'merchant') {
    return new URLSearchParams({ scope: 'merchant' })
  }

  if (scope.scopeKind === 'group') {
    if (!scope.scopeId) throw new ApiError(String(i18n.t('activity.groupUnavailable')), 400)
    return new URLSearchParams({ scope: 'group', groupId: scope.scopeId })
  }

  const companyId = scope.scopeId ?? ''

  if (UUID_PATTERN.test(companyId)) {
    return new URLSearchParams({
      scope: 'company',
      companyId: companyId.toLowerCase(),
    })
  }

  // The current company switcher can still contain mock catalog IDs.
  // Resolve through the stable company code, never through its name
  // and never fall back to the first company.
  const [catalog, database] = await Promise.all([
    fetchCompanies(signal),
    apiRequest<{ items: BackendCompany[] }>(
      '/api/identity/organization-companies',
      {
        auth: true,
        cache: 'no-store',
        signal,
      },
    ),
  ])

  checkSession(token, signal)

  const code = catalog.items.find(
    company => company.id === companyId,
  )?.code

  const selected = database.items.find(
    company =>
      company.id === companyId ||
      (code !== undefined && company.code === code),
  )

  if (!selected) {
    throw new ApiError(
      String(i18n.t('activity.companyUnavailable')),
      403,
    )
  }

  return new URLSearchParams({
    scope: 'company',
    companyId: selected.id,
  })
}

function classifyModule(row: BackendSummary): ActivityModule {
  if (row.action.startsWith('identity.session.')) return 'system'

  if (row.action.includes('.special_tick.')) return 'organization'

  if (
    ['role', 'role_template', 'membership'].includes(row.resourceType) ||
    row.action === 'identity.user.roles.updated'
  ) {
    return 'roles'
  }

  if (
    ['department', 'position', 'position_assignment']
      .includes(row.resourceType)
  ) {
    return 'organization'
  }

  if (['user', 'invitation'].includes(row.resourceType)) {
    return 'employees'
  }

  return 'system'
}

function classifyAction(code: string): ActivityAction {
  if (code.startsWith('identity.session.logout.')) return 'logout'

  if (
    code.startsWith('identity.session.login.') ||
    code === 'identity.session.local_test_login' ||
    code === 'identity.session.deployed_test_login'
  ) {
    return 'login'
  }

  if (code.endsWith('.created') || code === 'invitation.sent') {
    return 'created'
  }

  if (code.endsWith('.deleted')) return 'deleted'

  return 'updated'
}

const ACTION_KEYS: Record<string, string> = {
  'identity.role_template.created': 'activity.action.createRoleTemplate',
  'identity.role_template.permissions.saved': 'activity.action.saveRoleTemplate',
  'identity.role_template.renamed': 'activity.action.renameRoleTemplate',
  'identity.role_template.deleted': 'activity.action.deleteRoleTemplate',
  'identity.role_template.status.updated': 'activity.action.setTemplateStatus',
  'identity.membership.permissions.saved': 'activity.action.saveMemberPermissions',
  'identity.membership.special_tick.updated': 'activity.action.setExecutiveTick',
  'identity.department.special_tick.updated': 'activity.action.setDepartmentTick',
  'identity.position.updated': 'activity.action.updatePosition',
  'identity.user.created': 'activity.action.createEmployee',
  'identity.user.updated': 'activity.action.updateEmployee',
  'identity.role.updated': 'activity.action.updateRole',
  'identity.role.deleted': 'activity.action.deleteRole',
  'identity.department.created': 'activity.action.createDepartment',
  'identity.department.updated': 'activity.action.updateDepartment',
  'identity.position.created': 'activity.action.createPosition',
  'identity.user.company_access.granted': 'activity.action.grantCompanyAccess',
  'identity.user.company_access.revoked': 'activity.action.revokeCompanyAccess',
  'identity.user.group_access.granted': 'activity.action.grantGroupAccess',
  'identity.user.group_access.revoked': 'activity.action.revokeGroupAccess',
}

const RESOURCE_KEYS: Record<string, string> = {
  user: 'activity.resource.employee',
  role: 'activity.resource.role',
  role_template: 'activity.resource.roleTemplate',
  membership: 'activity.resource.employee',
  department: 'activity.resource.department',
  position: 'activity.resource.position',
  position_assignment: 'activity.resource.positionAssignment',
  invitation: 'activity.resource.invitation',
  session: 'activity.resource.session',
}

function targetLabel(row: BackendSummary): string {
  const resourceKey = RESOURCE_KEYS[row.resourceType]
  const resourceLabel = String(i18n.t(resourceKey ?? 'activity.resource.unknown'))

  if (row.resourceType === 'session') return resourceLabel

  const name = row.resourceName?.trim()
  // The API currently falls back to resourceId when a name cannot be resolved.
  if (name && name !== row.resourceId?.trim()) return name
  if (row.resourceType === 'role_template' && row.resourceId) {
    return String(i18n.t('activity.deletedTemplate', { id: row.resourceId }))
  }

  return String(i18n.t('activity.targetNameUnavailable', {
    resource: resourceLabel,
  }))
}

function toSummary(row: BackendSummary): ActivitySummary {
  if (
    !row ||
    typeof row.id !== 'string' ||
    typeof row.action !== 'string' ||
    typeof row.resourceType !== 'string' ||
    !['merchant', 'company', 'group'].includes(row.scopeKind) ||
    !['success', 'failure'].includes(row.result) ||
    !Number.isFinite(Date.parse(row.occurredAt))
  ) {
    throw new ApiError(
      String(i18n.t('activity.invalidResponse')),
      502,
    )
  }

  const module = classifyModule(row)
  const action = classifyAction(row.action)
  const actor = row.actorName?.trim()
    || row.actorId
    || String(i18n.t('activity.unverifiedActor'))

  const initials = row.actorId
    ? actor.split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(part => Array.from(part)[0] ?? '')
      .join('')
      .toUpperCase()
    : '?'

  return {
    id: row.id,
    scopeKind: row.scopeKind,
    companyId: row.companyId ?? '',
    groupId: row.groupId,
    groupName: row.groupName,
    company: row.companyName ?? row.companyId ?? '',
    actorId: row.actorId ?? '',
    actor,
    initials,
    occurredAt: row.occurredAt,
    module,
    moduleKey: `activity.module.${module}`,
    action,
    actionKey: ACTION_KEYS[row.action] ?? `activity.action.${action}`,
    target: targetLabel(row),
    result: row.result,
    resourceKey: RESOURCE_KEYS[row.resourceType] ?? row.resourceType,
    eventCode: row.action,
  }
}

function isObject(
  value: unknown,
): value is Record<string, unknown> {
  return typeof value === 'object'
    && value !== null
    && !Array.isArray(value)
}

const PERMISSION_LABEL_KEYS: Record<string, string> = {
  'identity.employees.mfa.require': 'access.requireEmployeeMfa',
  'identity.employees.read': 'access.viewEmployees',
  'identity.employees.create': 'access.createEmployees',
  'identity.employees.update': 'access.editEmployees',
  'identity.employees.delete': 'access.deleteEmployees',
  'audit.read': 'access.viewActivity',
  'organization.read': 'access.viewOrganization',
  'organization.create': 'access.createOrganization',
  'organization.update': 'access.updateOrganization',
  'organization.delete': 'access.deleteOrganization',
  'organization.manage': 'access.manageOrganization',
  'roles.read': 'access.viewRoles',
  'roles.create': 'access.createRoles',
  'roles.rename': 'access.renameRoles',
  'roles.permissions.update': 'access.changeRolePermissions',
  'roles.status.update': 'access.changeRoleStatus',
  'roles.assign': 'access.assignRoles',
  'roles.delete': 'access.deleteRoles',
}

function permissionLabel(code: string): string {
  if (code.startsWith('ai.')) return String(i18n.t('activity.permission.' + code, { defaultValue: code }))
  const key = PERMISSION_LABEL_KEYS[code]

  return key
    ? String(i18n.t(key, { defaultValue: code }))
    : code
}

function referenceLabel(
  id: string,
  names: Record<string, string>,
  resourceKey: string,
): string {
  if (!id.trim()) return ''

  const name = Object.hasOwn(names, id) ? names[id] : undefined

  return typeof name === 'string' && name.trim()
    ? name
    : String(i18n.t('activity.targetNameUnavailable', {
        resource: i18n.t(resourceKey),
      }))
}

function displayValue(
  value: unknown,
  field: string,
  references: ActivityReferences,
): string {
  if (value === null || value === undefined) return ''

  if (typeof value === 'boolean') {
    return String(i18n.t(`activity.value.${value}`))
  }

  if (typeof value === 'number') return String(value)

  if (typeof value === 'string') {
    if (field === 'templateId') return references.templates[value] ?? String(i18n.t('activity.deletedTemplate', { id: value }))
    if (['departmentId', 'parentId'].includes(field)) {
      return referenceLabel(
        value,
        references.departments,
        'activity.resource.department',
      )
    }

    if (['positionId', 'executivePositionId', 'reportsToPositionId'].includes(field)) {
      return referenceLabel(
        value,
        references.positions,
        'activity.resource.position',
      )
    }

    if (
      ['status', 'userStatus', 'loginMethod', 'reason'].includes(field)
    ) {
      return String(i18n.t(
        `activity.value.${value}`,
        { defaultValue: value },
      ))
    }

    return value
  }

  if (
    Array.isArray(value) &&
    value.every(item => typeof item === 'string')
  ) {
    if (['permissionIds', 'added', 'removed'].includes(field)) {
      return value.map(id => permissionLabel(references.permissions[id] ?? id)).join(', ')
    }
    if (field === 'unlinkedMembershipIds') return value.map(id => references.members[id] ?? id).join(', ')
    if (field === 'permissions') {
      return value.map(permissionLabel).join(', ')
    }

    if (field === 'roleIds') {
      return value.map(id => referenceLabel(
        id,
        references.roles,
        'activity.resource.role',
      )).join(', ')
    }

    return value.join(', ')
  }

  if (field === 'members' && isObject(value)) {
    return Object.entries(value).map(([id, status]) => {
      const raw = String(status)
      const [code, permission] = raw.split(':')
      const label = i18n.t('access.syncReason.' + code, {
        defaultValue: raw,
        permission: permissionLabel(references.permissions[permission] ?? permission ?? ''),
      })
      return `${references.members[id] ?? id}: ${label}`
    }).join('\n')
  }
  return String(i18n.t('activity.redacted'))
}

function toChanges(
  changes: Record<string, unknown>,
  references: ActivityReferences,
): ActivityChange[] {
  return Object.entries(changes)
    .filter(([field]) => field !== '_unavailable' && field !== 'templateName')
    .map(([field, value]) => {
      const base = {
        field,
        labelKey: `activity.field.${field}`,
      }

      if (isObject(value) && value.redacted === true) {
        return {
          ...base,
          before: '',
          after: String(i18n.t('activity.redacted')),
          singleValue: true,
        }
      }

      if (
        isObject(value) &&
        Object.hasOwn(value, 'before') &&
        Object.hasOwn(value, 'after')
      ) {
        return {
          ...base,
          before: displayValue(value.before, field, references),
          after: displayValue(value.after, field, references),
        }
      }

      return {
        ...base,
        before: '',
        after: displayValue(value, field, references),
      }
    })
}

export async function fetchActivityPage(
  query: ActivityQuery,
  signal?: AbortSignal,
): Promise<ActivityPageResult> {
  const params = await scopeParams(query, signal)

  params.set('page', String(query.page))
  params.set('pageSize', String(query.pageSize))
  params.set('sortBy', query.sortBy)
  params.set('sortDirection', query.sortDirection)

  for (
    const key of [
      'query', 'actor', 'module', 'action', 'result', 'from', 'to',
    ] as const
  ) {
    const value = query[key]

    // "all" is a valid search word, but a dropdown sentinel.
    if (value && (key === 'query' || value !== 'all')) {
      params.set(key, value)
    }
  }

  const data = await apiRequest<BackendPage>(
    '/api/identity/activity?' + params,
    { auth: true, cache: 'no-store', signal },
  )

  if (
    !data ||
    !Array.isArray(data.items) ||
    !Number.isSafeInteger(data.total) ||
    data.total < 0 ||
    !Number.isSafeInteger(data.page) ||
    data.page < 1 ||
    !Number.isSafeInteger(data.pageSize) ||
    data.pageSize < 1 ||
    data.pageSize > 200
  ) {
    throw new ApiError(
      String(i18n.t('activity.invalidResponse')),
      502,
    )
  }

  return {
    items: data.items.map(toSummary),
    total: data.total,
    page: data.page,
    pageSize: data.pageSize,
    source: 'backend',
  }
}

export async function fetchActivityFilters(
  scope: ActivityScope,
  signal?: AbortSignal,
): Promise<ActivityFilterOptions> {
  const params = await scopeParams(scope, signal)

  const data = await apiRequest<ActivityFilterOptions>(
    '/api/identity/activity/filters?' + params,
    { auth: true, cache: 'no-store', signal },
  )

  return {
    ...data,
    selectedCompanyId: params.get('companyId') ?? params.get('groupId') ?? 'merchant',
  }
}

export async function fetchActivityDetail(
  scope: ActivityScope,
  id: string,
  signal?: AbortSignal,
): Promise<ActivityEvent> {
  const params = await scopeParams(scope, signal)

  const data = await apiRequest<BackendDetail>(
    '/api/identity/activity/' + encodeURIComponent(id) + '?' + params,
    { auth: true, cache: 'no-store', signal },
  )

  const changes = isObject(data.changes) ? data.changes : {}
  const changesUnavailable =
    !isObject(data.changes) || changes._unavailable === true

  const references: ActivityReferences = {
    templates: isObject(data.references?.templates) ? data.references.templates : {},
    permissions: isObject(data.references?.permissions) ? data.references.permissions : {},
    members: isObject(data.references?.members) ? data.references.members : {},
    roles: isObject(data.references?.roles)
      ? data.references.roles
      : {},
    departments: isObject(data.references?.departments)
      ? data.references.departments
      : {},
    positions: isObject(data.references?.positions)
      ? data.references.positions
      : {},
  }

  return {
    ...toSummary(data.summary),
    email: '',
    changesUnavailable,
    changes: changesUnavailable
      ? []
      : toChanges(changes, references),
  }
}
