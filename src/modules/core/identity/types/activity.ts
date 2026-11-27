export type ActivityModule =
  | 'employees'
  | 'organization'
  | 'roles'
  | 'system'

export type ActivityAction =
  | 'created'
  | 'updated'
  | 'deleted'
  | 'login'
  | 'logout'

export type ActivityResult = 'success' | 'failure'

export type ActivityChange = {
  field: string
  labelKey: string
  before: string
  after: string
  singleValue?: boolean
}

export type ActivityEvent = {
  id: string
  companyId: string
  scopeKind: 'merchant' | 'company' | 'group'
  groupId?: string | null
  groupName?: string | null
  actorId: string
  occurredAt: string
  actor: string
  email: string
  initials: string
  module: ActivityModule
  moduleKey: string
  action: ActivityAction
  actionKey: string
  target: string
  result: ActivityResult
  company: string
  resourceKey: string
  eventCode?: string
  changesUnavailable?: boolean
  changes: ActivityChange[]
}

export type ActivitySummary =
  Omit<ActivityEvent, 'changes' | 'email'>

export type ActivityFilters = {
  query: string
  actor: string
  module: string
  action: string
  result: string
  from: string
  to: string
}

export type ActivityQuery = ActivityFilters & {
  scopeKind: ActivityScope['scopeKind']
  scopeId?: string
  scopeName?: string
  page: number
  pageSize: number
  sortBy: 'occurredAt' | 'actor' | 'scope' | 'module' | 'action' | 'target' | 'result'
  sortDirection: 'asc' | 'desc'
}

export type ActivityPageResult = {
  items: ActivitySummary[]
  total: number
  page: number
  pageSize: number
  source: 'mock' | 'backend'
}

export type ActivityFilterOptions = {
  companies: { value: string; label: string }[]
  actors: { value: string; label: string }[]
  modules: ActivityModule[]
  actions: ActivityAction[]
  results: ActivityResult[]
  selectedCompanyId?: string
}

export type ActivityScope = {
  scopeKind: 'merchant' | 'company' | 'group'
  scopeId?: string
  scopeName?: string
}
