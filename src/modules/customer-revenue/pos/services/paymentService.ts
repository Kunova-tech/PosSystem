import { apiRequest } from '@/services/httpClient'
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

export async function fetchPaymentMethods(catalog: PosCatalogContext, signal?: AbortSignal) {
  const methods = await apiRequest<PaymentMethod[]>(posOwnerPath(catalog) + '/payment-methods?activeOnly=true', {
    cache: 'no-store', signal,
  })
  if (!Array.isArray(methods) || methods.some(method => !method || method.catalogId !== catalog.catalogId
    || !Number.isSafeInteger(method.id) || method.id <= 0 || typeof method.name !== 'string' || !method.name.trim()
    || !['CASH', 'CARD', 'QR', 'OTHER'].includes(method.methodType))
    || new Set(methods.map(method => method.id)).size !== methods.length) throw new Error('Invalid payment methods.')
  return methods.filter(method => method.active === true)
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
