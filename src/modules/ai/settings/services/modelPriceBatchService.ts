import { apiRequest } from '@/services/httpClient'
import type { PriceHistoryItem } from './modelPricesService'

export type PriceSyncStatus = 'RUNNING' | 'SUCCEEDED' | 'FAILED'

export type PriceSyncBatch = {
  id: string
  providerId: string
  actorUserId: string | null
  actorName?: string | null
  status: PriceSyncStatus
  totalModels: number
  changedModels: number
  startedAt: string
  finishedAt: string | null
  errorCode: string | null
}

export type PriceSyncBatchPage = {
  available: boolean
  page: number
  pageSize: number
  total: number
  items: PriceSyncBatch[]
}

export type PriceSyncBatchQuery = {
  companyId: string
  providerId?: string
  status?: PriceSyncStatus
  from: string
  to: string
  page?: number
  pageSize?: number
}

const statuses = new Set(['RUNNING', 'SUCCEEDED', 'FAILED'])

function identifier(value: unknown, maximum: number): value is string {
  return typeof value === 'string' &&
    new RegExp(`^[A-Za-z0-9_-]{1,${maximum}}$`).test(value)
}

function uuid(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      .test(value)
}

function timestamp(value: unknown): value is string {
  return typeof value === 'string' &&
    Number.isFinite(Date.parse(value))
}

function nonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0
}

export function validatePriceSyncBatch(value: unknown): PriceSyncBatch {
  if (!value || typeof value !== 'object') {
    throw new Error('Invalid price synchronization batch.')
  }

  const item = value as PriceSyncBatch

  if (
    !uuid(item.id) ||
    !identifier(item.providerId, 36) ||
    (item.actorUserId !== null &&
      !identifier(item.actorUserId, 64)) ||
    (item.actorName != null && typeof item.actorName !== 'string') ||
    !statuses.has(item.status) ||
    !nonNegativeInteger(item.totalModels) ||
    !nonNegativeInteger(item.changedModels) ||
    item.changedModels > item.totalModels ||
    !timestamp(item.startedAt)
  ) {
    throw new Error('Invalid price synchronization batch.')
  }

  if (item.status === 'RUNNING') {
    if (
      item.finishedAt !== null ||
      item.errorCode !== null ||
      item.changedModels !== 0
    ) {
      throw new Error('Invalid running synchronization batch.')
    }
  } else {
    if (
      !timestamp(item.finishedAt) ||
      Date.parse(item.finishedAt) < Date.parse(item.startedAt)
    ) {
      throw new Error('Invalid synchronization completion time.')
    }

    if (item.status === 'SUCCEEDED' && item.errorCode !== null) {
      throw new Error('Invalid successful synchronization batch.')
    }

    if (
      item.status === 'FAILED' &&
      (
        item.changedModels !== 0 ||
        typeof item.errorCode !== 'string' ||
        !/^[A-Z0-9_]{1,64}$/.test(item.errorCode)
      )
    ) {
      throw new Error('Invalid failed synchronization batch.')
    }
  }

  return item
}

export async function fetchPriceSyncBatches(
  input: PriceSyncBatchQuery,
  signal?: AbortSignal,
): Promise<PriceSyncBatchPage> {
  const page = input.page ?? 0
  const pageSize = input.pageSize ?? 25

  if (
    !identifier(input.companyId, 64) ||
    (input.providerId !== undefined &&
      !identifier(input.providerId, 36)) ||
    (input.status !== undefined && !statuses.has(input.status)) ||
    !timestamp(input.from) ||
    !timestamp(input.to) ||
    Date.parse(input.from) >= Date.parse(input.to) ||
    !nonNegativeInteger(page) ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 || pageSize > 100
  ) {
    throw new Error('Invalid synchronization history filters.')
  }

  const parameters = new URLSearchParams({
    companyId: input.companyId,
    from: new Date(input.from).toISOString(),
    to: new Date(input.to).toISOString(),
    page: String(page),
    pageSize: String(pageSize),
  })

  if (input.providerId !== undefined) {
    parameters.set('providerId', input.providerId)
  }

  if (input.status !== undefined) {
    parameters.set('status', input.status)
  }

  const result = await apiRequest<PriceSyncBatchPage>(
    `/api/ai/model-prices/batches?${parameters}`,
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
    !nonNegativeInteger(result.total) ||
    !Array.isArray(result.items) ||
    result.items.length > pageSize ||
    result.total < result.items.length ||
    (!result.available &&
      (result.total !== 0 || result.items.length !== 0))
  ) {
    throw new Error('Invalid synchronization history response.')
  }

  const ids = new Set<string>()

  for (const value of result.items) {
    const item = validatePriceSyncBatch(value)
    const normalizedId = item.id.toLowerCase()

    if (
      ids.has(normalizedId) ||
      (input.providerId !== undefined &&
        item.providerId !== input.providerId) ||
      (input.status !== undefined && item.status !== input.status)
    ) {
      throw new Error('Synchronization history does not match its filters.')
    }

    ids.add(normalizedId)
  }

  return result
}

export type PriceBatchChange = {
  modelId: string
  history: PriceHistoryItem
}

export type PriceBatchChangesPage = {
  available: boolean
  batch: PriceSyncBatch | null
  page: number
  pageSize: number
  total: number
  items: PriceBatchChange[]
}

export type PriceBatchChangesQuery = {
  companyId: string
  providerId: string
  batchId: string
  search?: string
  page?: number
  pageSize?: number
}

function snapshotObject(value: unknown, allowNull: boolean): boolean {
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

export async function fetchPriceBatchChanges(
  input: PriceBatchChangesQuery,
  signal?: AbortSignal,
): Promise<PriceBatchChangesPage> {
  const page = input.page ?? 0
  const pageSize = input.pageSize ?? 25

  if (
    !identifier(input.companyId, 64) ||
    !identifier(input.providerId, 36) ||
    !uuid(input.batchId) ||
    (input.search !== undefined && typeof input.search !== 'string') ||
    !nonNegativeInteger(page) ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 || pageSize > 100
  ) {
    throw new Error('Invalid batch change filters.')
  }

  const search = input.search?.trim() ?? ''

  if (search.length > 200) {
    throw new Error('Model search is too long.')
  }

  const parameters = new URLSearchParams({
    companyId: input.companyId,
    providerId: input.providerId,
    page: String(page),
    pageSize: String(pageSize),
  })

  if (search) parameters.set('search', search)

  const result = await apiRequest<PriceBatchChangesPage>(
    `/api/ai/model-prices/batches/${encodeURIComponent(input.batchId)}/changes?${parameters}`,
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
    !nonNegativeInteger(result.total) ||
    !Array.isArray(result.items) ||
    result.items.length > pageSize ||
    result.total < result.items.length
  ) {
    throw new Error('Invalid batch change response.')
  }

  if (!result.available) {
    if (
      result.batch !== null ||
      result.total !== 0 ||
      result.items.length !== 0
    ) {
      throw new Error('Invalid unavailable batch change response.')
    }

    return result
  }

  const batch = validatePriceSyncBatch(result.batch)

  if (
    batch.id.toLowerCase() !== input.batchId.toLowerCase() ||
    batch.providerId !== input.providerId ||
    result.total > batch.changedModels ||
    (batch.status !== 'SUCCEEDED' && result.total !== 0)
  ) {
    throw new Error('Batch changes do not match the requested batch.')
  }

  const historyIds = new Set<number>()
  const modelIds = new Set<string>()

  for (const item of result.items) {
    const history = item?.history

    if (
      !item ||
      typeof item.modelId !== 'string' ||
      !/^[\x21-\x7E]{1,200}$/.test(item.modelId) ||
      modelIds.has(item.modelId) ||
      !history ||
      !nonNegativeInteger(history.id) || history.id === 0 ||
      historyIds.has(history.id) ||
      history.changeType !== 'CATALOG_SYNC' ||
      (history.actorUserId !== null &&
        !identifier(history.actorUserId, 64)) ||
      (history.beforeVersion !== null &&
        !nonNegativeInteger(history.beforeVersion)) ||
      !nonNegativeInteger(history.afterVersion) ||
      (history.beforeVersion !== null &&
        history.afterVersion <= history.beforeVersion) ||
      !snapshotObject(history.beforeSnapshot, true) ||
      !snapshotObject(history.afterSnapshot, false) ||
      ((history.beforeVersion === null) !==
        (history.beforeSnapshot === null)) ||
      !timestamp(history.changedAt)
    ) {
      throw new Error('Invalid batch model change.')
    }

    historyIds.add(history.id)
    modelIds.add(item.modelId)
  }

  return result
}