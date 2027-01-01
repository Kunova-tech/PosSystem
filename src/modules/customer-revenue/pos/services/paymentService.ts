import { apiRequest, ApiError } from '@/services/httpClient'
import { posOwnerPath, type PosCatalogContext } from './posCatalogService'
import type { SavedOrderUnit } from './orderService'

export type PaymentMethod = {
  id: number
  catalogId: number
  name: string
  methodType: 'CASH' | 'CARD' | 'QR' | 'OTHER'
  active: boolean
  displayOrder: number
}

export async function fetchPaymentMethods(catalog: PosCatalogContext, signal?: AbortSignal, activeOnly = true) {
  const methods = await apiRequest<PaymentMethod[]>(posOwnerPath(catalog) + '/payment-methods?activeOnly=' + activeOnly, {
    cache: 'no-store', signal,
  })
  validateMethods(catalog, methods)
  return activeOnly ? methods.filter(method => method.active === true) : methods
}

function validateMethods(catalog: PosCatalogContext, methods: PaymentMethod[]) {
  if (!Array.isArray(methods) || methods.some(method => !method || method.catalogId !== catalog.catalogId
    || !Number.isSafeInteger(method.id) || method.id <= 0 || typeof method.name !== 'string' || !method.name.trim()
    || typeof method.active !== 'boolean' || !['CASH', 'CARD', 'QR', 'OTHER'].includes(method.methodType))
    || new Set(methods.map(method => method.id)).size !== methods.length) throw new Error('Invalid payment methods.')
}

export type MethodChange =
  | { action: 'save'; id?: number; name: string; methodType: PaymentMethod['methodType'] }
  | { action: 'toggle' | 'delete'; id: number }
  | { action: 'order'; orderedIds: number[] }

class InvalidMethodChange extends Error {}

export function methodChangeError(error: unknown) {
  if (error instanceof InvalidMethodChange) return 'pos.pmInvalid'
  if (error instanceof ApiError) {
    if (error.status === 400 || error.status === 422) return 'pos.pmInvalid'
    if (error.status === 401 || error.status === 403) return 'pos.pmDenied'
    if (error.status === 404) return 'pos.pmConflict'
    if (error.status === 409) {
      if (error.code === 'DUPLICATE_NAME') return 'pos.pmDuplicate'
      if (error.code === 'IN_USE') return 'pos.pmReferenced'
      if (error.code === 'LAST_ACTIVE') return 'pos.pmLast'
      return 'pos.pmConflict'
    }
  }
  return 'pos.pmUnconfirmed'
}

export async function changePaymentMethods(catalog: PosCatalogContext, rows: PaymentMethod[], change: MethodChange, signal?: AbortSignal) {
  validateMethods(catalog, rows)
  const path = posOwnerPath(catalog) + '/payment-methods'
  if (change.action === 'order') {
    const { orderedIds } = change
    const ids = new Set(orderedIds)
    if (!rows.length || orderedIds.length !== rows.length || ids.size !== rows.length || rows.some(row => !ids.has(row.id))) {
      throw new InvalidMethodChange('Invalid payment method order.')
    }
    const result = await apiRequest<PaymentMethod[]>(path + '/order', { method: 'PUT', body: { orderedIds }, signal })
    validateMethods(catalog, result)
    if (result.length !== rows.length || result.some((row, i) => row.id !== orderedIds[i])) throw new Error('Unexpected order.')
    return result
  }
  const current = rows.find(row => row.id === change.id)
  if (change.id !== undefined && !current) throw new InvalidMethodChange('Unknown payment method.')
  let saved: PaymentMethod
  if (change.action === 'save') {
    const name = change.name.trim()
    if (!name || name.length > 100) throw new InvalidMethodChange('Invalid payment method name.')
    saved = await apiRequest<PaymentMethod>(current ? path + '/' + current.id : path, {
      method: current ? 'PUT' : 'POST', body: { name, methodType: change.methodType }, signal,
    })
  } else {
    if (!current) throw new InvalidMethodChange('Unknown payment method.')
    if (change.action === 'delete') {
      if (current.active) throw new InvalidMethodChange('Deactivate first.')
      await apiRequest<void>(path + '/' + current.id, { method: 'DELETE', signal })
      return rows.filter(row => row.id !== current.id)
    }
    if (current.active && rows.filter(row => row.active).length === 1) throw new InvalidMethodChange('Last active method.')
    saved = await apiRequest<PaymentMethod>(path + '/' + current.id + '/active', {
      method: 'PUT', body: { active: !current.active }, signal,
    })
  }
  validateMethods(catalog, [saved])
  if (current ? saved.id !== current.id : rows.some(row => row.id === saved.id)) throw new Error('Unexpected payment method.')
  return current ? rows.map(row => row.id === saved.id ? saved : row) : [...rows, saved]
}

export type CheckoutUnit = Pick<SavedOrderUnit, 'id' | 'version' | 'itemId' | 'orderId' | 'code' | 'name' | 'price' | 'options' | 'remark'> & {
  orderNumber: string
}

export type Checkout = {
  tableId: number
  tableName: string
  sessionId: string | null
  totalAmount: number
  units: CheckoutUnit[]
}

export async function loadCheckout(catalog: PosCatalogContext, tableId: number, signal: AbortSignal, expectedSession?: string) {
  const pending = openCheckout(catalog, tableId, signal)
  const methods = fetchPaymentMethods(catalog, signal).catch(() => null)
  const checkout = await pending
  const needsMethods = checkout.totalAmount > 0 && (!expectedSession || checkout.sessionId === expectedSession)
  return { checkout, methods: needsMethods ? await methods : [] }
}

export async function openCheckout(catalog: PosCatalogContext, tableId: number, signal?: AbortSignal) {
  if (!Number.isSafeInteger(tableId) || tableId <= 0) throw new Error('Invalid checkout table.')
  const checkout = await apiRequest<Checkout>(posOwnerPath(catalog) + '/payments/checkout/' + tableId, {
    method: 'POST', cache: 'no-store', signal,
  })
  if (checkout?.tableId !== tableId || typeof checkout.tableName !== 'string' || !Array.isArray(checkout.units)
    || !Number.isFinite(checkout.totalAmount) || checkout.totalAmount < 0) throw new Error('Invalid checkout.')

  const ids = new Set<string>()
  let cents = 0
  for (const unit of checkout.units) {
    if (!unit || typeof unit.id !== 'string' || !unit.id || ids.has(unit.id)
      || !Number.isSafeInteger(unit.version) || unit.version < 0 || typeof unit.name !== 'string'
      || !Number.isFinite(unit.price) || unit.price < 0 || !Array.isArray(unit.options)
      || typeof unit.orderId !== 'string' || !unit.orderId || typeof unit.orderNumber !== 'string' || !unit.orderNumber
      || (unit.remark != null && typeof unit.remark !== 'string')
      || unit.options.some(option => !option || typeof option.name !== 'string' || typeof option.className !== 'string')) {
      throw new Error('Invalid checkout portion.')
    }
    ids.add(unit.id)
    cents += Math.round(unit.price * 100)
  }
  if ((ids.size ? typeof checkout.sessionId !== 'string' || !checkout.sessionId : checkout.sessionId != null)
    || !Number.isSafeInteger(cents) || cents !== Math.round(checkout.totalAmount * 100)) throw new Error('Inconsistent checkout.')
  return checkout
}
