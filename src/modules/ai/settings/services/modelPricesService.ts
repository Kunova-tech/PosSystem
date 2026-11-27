import { apiRequest } from '@/services/httpClient'

export type PriceMode = 'AUTO' | 'MANUAL'

export type PriceCatalogStatus =
  | 'NOT_SYNCED'
  | 'BASIC'
  | 'COMPLEX'
  | 'MISSING'
  | 'UNSUPPORTED'

export type ModelPricing = {
  priceMode: PriceMode
  autoInputUsdPerMillion: string | null
  autoOutputUsdPerMillion: string | null
  manualInputUsdPerMillion: string | null
  manualOutputUsdPerMillion: string | null
  catalogStatus: PriceCatalogStatus
  catalogSource: string | null
  catalogCheckedAt: string | null
  lastSyncStatus: 'NOT_SYNCED' | 'SUCCEEDED' | 'FAILED'
  lastSyncAttemptAt: string | null
  lastSyncErrorCode: string | null
  version: number | null
  catalogReason?: string | null
}

export type ModelPriceItem = {
  modelConfigId: string
  modelId: string
  modelName: string
  pricing: ModelPricing
}

export type PriceSyncResult = {
  total: number
  basic: number
  complex: number
  missing: number
  unsupported: number
  manualOverridesRetained: number
  checkedAt: string
}

export type SaveModelPrice = {
  priceMode: PriceMode
  inputUsdPerMillion: string | null
  outputUsdPerMillion: string | null
  expectedVersion: number | null
}

const catalogStatuses = new Set([
  'NOT_SYNCED', 'BASIC', 'COMPLEX', 'MISSING', 'UNSUPPORTED',
])

// USD per million tokens; retain strings throughout the client.
function validPrice(value: unknown): value is string {
  return typeof value === 'string' &&
    /^\d{1,18}(?:\.\d{1,12})?$/.test(value)
}

function nullableString(value: unknown) {
  return value === null || typeof value === 'string'
}

function validPair(input: unknown, output: unknown) {
  return (input === null && output === null) ||
    (validPrice(input) && validPrice(output))
}

function validVersion(value: unknown) {
  return value === null ||
    (typeof value === 'number' &&
      Number.isSafeInteger(value) &&
      value >= 0)
}

function identifier(value: string, maximum = 64) {
  if (!new RegExp(`^[A-Za-z0-9_-]{1,${maximum}}$`).test(value)) {
    throw new Error('A valid scoped identifier is required.')
  }
}

function query(companyId: string, providerId: string) {
  identifier(companyId)
  identifier(providerId, 36)
  return new URLSearchParams({ companyId, providerId })
}

function validatePricing(value: ModelPricing): ModelPricing {
  if (
    !value ||
    !['AUTO', 'MANUAL'].includes(value.priceMode) ||
    !catalogStatuses.has(value.catalogStatus) ||
    !['NOT_SYNCED', 'SUCCEEDED', 'FAILED'].includes(value.lastSyncStatus) ||
    !validPair(
      value.autoInputUsdPerMillion,
      value.autoOutputUsdPerMillion,
    ) ||
    !validPair(
      value.manualInputUsdPerMillion,
      value.manualOutputUsdPerMillion,
    ) ||
    !nullableString(value.catalogSource) ||
    (value.catalogReason !== undefined &&
      !nullableString(value.catalogReason)) ||
    !nullableString(value.catalogCheckedAt) ||
    !nullableString(value.lastSyncAttemptAt) ||
    !nullableString(value.lastSyncErrorCode) ||
    !validVersion(value.version)
  ) {
    throw new Error('Invalid model pricing response.')
  }

  if (
    value.priceMode === 'MANUAL' &&
    value.manualInputUsdPerMillion === null
  ) {
    throw new Error('Manual pricing is incomplete.')
  }

  if (
    ['BASIC', 'COMPLEX'].includes(value.catalogStatus) &&
    value.autoInputUsdPerMillion === null
  ) {
    throw new Error('Catalog pricing is incomplete.')
  }

  return value
}

export async function fetchModelPrices(
  companyId: string,
  providerId: string,
  signal?: AbortSignal,
): Promise<ModelPriceItem[]> {
  const parameters = query(companyId, providerId)

  const result = await apiRequest<ModelPriceItem[]>(
    `/api/ai/model-prices?${parameters}`,
    {
      auth: true,
      skipRefresh: true,
      cache: 'no-store',
      signal,
    },
  )

  if (!Array.isArray(result)) {
    throw new Error('Invalid model pricing list.')
  }

  const configurations = new Set<string>()
  const models = new Set<string>()

  for (const item of result) {
    if (
      !item ||
      typeof item.modelConfigId !== 'string' ||
      typeof item.modelId !== 'string' ||
      !item.modelId.trim() ||
      typeof item.modelName !== 'string'
    ) {
      throw new Error('Invalid model pricing item.')
    }

    identifier(item.modelConfigId, 36)

    if (
      configurations.has(item.modelConfigId) ||
      models.has(item.modelId)
    ) {
      throw new Error('Duplicate model pricing item.')
    }

    configurations.add(item.modelConfigId)
    models.add(item.modelId)
    validatePricing(item.pricing)
  }

  return result
}

export async function syncModelPrices(
  companyId: string,
  providerId: string,
  signal?: AbortSignal,
): Promise<PriceSyncResult> {
  query(companyId, providerId)

  const result = await apiRequest<PriceSyncResult>(
    '/api/ai/model-prices/sync',
    {
      method: 'POST',
      body: { companyId, providerId },
      auth: true,
      skipRefresh: true,
      signal,
    },
  )

  const counts = result && [
    result.total,
    result.basic,
    result.complex,
    result.missing,
    result.unsupported,
    result.manualOverridesRetained,
  ]

  if (
    !counts ||
    counts.some(value => !Number.isSafeInteger(value) || value < 0) ||
    result.basic + result.complex +
    result.missing + result.unsupported !== result.total ||
    result.manualOverridesRetained > result.total ||
    typeof result.checkedAt !== 'string'
  ) {
    throw new Error('Invalid price synchronization response.')
  }

  return result
}

export async function saveModelPrice(
  companyId: string,
  providerId: string,
  modelConfigId: string,
  input: SaveModelPrice,
  signal?: AbortSignal,
): Promise<ModelPricing> {
  query(companyId, providerId)
  identifier(modelConfigId, 36)

  if (
    !input ||
    !['AUTO', 'MANUAL'].includes(input.priceMode) ||
    !validVersion(input.expectedVersion) ||
    input.expectedVersion === Number.MAX_SAFE_INTEGER
  ) {
    throw new Error('Select a valid pricing mode and version.')
  }

  if (input.priceMode === 'MANUAL') {
    if (
      !validPrice(input.inputUsdPerMillion) ||
      !validPrice(input.outputUsdPerMillion)
    ) {
      throw new Error(
        'Enter non-negative USD prices with up to 12 decimal places.',
      )
    }
  } else if (
    input.inputUsdPerMillion !== null ||
    input.outputUsdPerMillion !== null
  ) {
    throw new Error('Automatic mode must not submit manual prices.')
  }

  const result = validatePricing(
    await apiRequest<ModelPricing>(
      `/api/ai/model-prices/${encodeURIComponent(modelConfigId)}`,
      {
        method: 'PUT',
        body: { companyId, providerId, ...input },
        auth: true,
        skipRefresh: true,
        signal,
      },
    ),
  )

  if (
    result.priceMode !== input.priceMode ||
    result.version !== (input.expectedVersion ?? 0) + 1
  ) {
    throw new Error(
      'Saved pricing did not match the request. Reload before editing.',
    )
  }

  return result
}

export type PriceCapabilities = {
  canSync: boolean
  canEdit: boolean
}

export async function fetchPriceCapabilities(
  companyId: string,
  signal?: AbortSignal,
): Promise<PriceCapabilities> {
  identifier(companyId, 64)

  const result = await apiRequest<PriceCapabilities>(
    '/api/ai/model-prices/capabilities?' +
    new URLSearchParams({ companyId }).toString(),
    {
      method: 'GET',
      auth: true,
      skipRefresh: true,
      cache: 'no-store',
      signal,
    },
  )

  if (
    !result ||
    typeof result.canSync !== 'boolean' ||
    typeof result.canEdit !== 'boolean'
  ) {
    throw new Error('Invalid model pricing capabilities response.')
  }

  return result
}

export type PriceHistoryItem = {
  id: number
  changeType: 'MANUAL_SAVE' | 'MODE_CHANGE' | 'CATALOG_SYNC'
  actorUserId: string | null
  beforeVersion: number | null
  afterVersion: number
  beforeSnapshot: string | null
  afterSnapshot: string
  changedAt: string
}

export type PriceHistoryPage = {
  available: boolean
  page: number
  pageSize: number
  total: number
  items: PriceHistoryItem[]
}

function validHistorySnapshot(
  value: unknown,
  allowNull: boolean,
): boolean {
  if (value === null) return allowNull
  if (typeof value !== 'string') return false

  try {
    const parsed: unknown = JSON.parse(value)
    return parsed !== null &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed)
  } catch {
    return false
  }
}

export async function fetchModelPriceHistory(
  companyId: string,
  providerId: string,
  modelConfigId: string,
  page = 0,
  pageSize = 25,
  signal?: AbortSignal,
): Promise<PriceHistoryPage> {
  const parameters = query(companyId, providerId)
  identifier(modelConfigId, 36)

  if (
    !Number.isSafeInteger(page) || page < 0 ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 || pageSize > 100
  ) {
    throw new Error('Invalid price history pagination.')
  }

  parameters.set('page', String(page))
  parameters.set('pageSize', String(pageSize))

  const result = await apiRequest<PriceHistoryPage>(
    `/api/ai/model-prices/${encodeURIComponent(modelConfigId)}/history?${parameters}`,
    {
      method: 'GET',
      auth: true,
      skipRefresh: true,
      cache: 'no-store',
      signal,
    },
  )

  if (
    !result ||
    typeof result.available !== 'boolean' ||
    result.page !== page ||
    result.pageSize !== pageSize ||
    !Number.isSafeInteger(result.total) ||
    result.total < 0 ||
    !Array.isArray(result.items) ||
    result.items.length > pageSize ||
    result.total < result.items.length ||
    (!result.available &&
      (result.total !== 0 || result.items.length !== 0))
  ) {
    throw new Error('Invalid price history response.')
  }

  const ids = new Set<number>()

  for (const item of result.items) {
    if (
      !item ||
      !Number.isSafeInteger(item.id) || item.id < 1 ||
      ids.has(item.id) ||
      !['MANUAL_SAVE', 'MODE_CHANGE', 'CATALOG_SYNC']
        .includes(item.changeType) ||
      !nullableString(item.actorUserId) ||
      !validVersion(item.beforeVersion) ||
      !Number.isSafeInteger(item.afterVersion) ||
      item.afterVersion < 0 ||
      (item.beforeVersion !== null &&
        item.afterVersion <= item.beforeVersion) ||
      !validHistorySnapshot(item.beforeSnapshot, true) ||
      !validHistorySnapshot(item.afterSnapshot, false) ||
      ((item.beforeVersion === null) !==
        (item.beforeSnapshot === null)) ||
      typeof item.changedAt !== 'string' ||
      !Number.isFinite(Date.parse(item.changedAt))
    ) {
      throw new Error('Invalid price history item.')
    }

    ids.add(item.id)
  }

  return result
}