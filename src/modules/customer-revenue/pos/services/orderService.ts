import { apiRequest } from '@/services/httpClient'
import { posOwnerPath, type PosCatalogContext } from './posCatalogService'

export type OrderSelection = { classId: number; optionIds: number[] }
export const fetchVoidReasons = (catalog: PosCatalogContext, signal?: AbortSignal) =>
  apiRequest<string[]>(posOwnerPath(catalog) + '/orders/void-reasons', { signal, cache: 'no-store' })
export const addVoidReason = (catalog: PosCatalogContext, reason: string) =>
  apiRequest<{ reason: string }>(posOwnerPath(catalog) + '/orders/void-reasons', { method: 'POST', body: { reason } })
export type OrderUnitRequest = { itemId: number; expectedPrice: number; selections: OrderSelection[]; remark?: string; openItemName?: string; openItemPrice?: number }
export type CreateOrderRequest = { requestKey: string; tableId: number; note: string; units: OrderUnitRequest[] }
export type SavedOrderUnit = {
  id: string; number: number; orderId: string; itemId: number; code: string; name: string; price: number; tableId: number
  paymentStatus: 'UNPAID' | 'PAID' | 'VOIDED'; kitchenStatus: 'PENDING' | 'PREPARING' | 'READY' | 'SERVED'; version: number
  options: { classId: number; optionId: number; itemId: number | null; className: string; name: string; pricingMode: string; price: number }[]
  remark?: string
  voidReason?: string | null
}
export type SavedOrder = { id: string; number: string; catalogId: number; originalTableId: number; note: string; createdAt: string; units: SavedOrderUnit[] }

function checked(order: SavedOrder, catalog: PosCatalogContext) {
  if (!order || order.catalogId !== catalog.catalogId || typeof order.id !== 'string' || !Array.isArray(order.units)
    || order.units.some(unit => !unit || unit.orderId !== order.id || typeof unit.id !== 'string' || !Number.isSafeInteger(unit.tableId)
      || !Number.isFinite(unit.price) || unit.price < 0 || !Array.isArray(unit.options))) throw new Error('Invalid saved order.')
  return order
}
export async function fetchOrders(catalog: PosCatalogContext, signal?: AbortSignal) {
  const orders = await apiRequest<SavedOrder[]>(posOwnerPath(catalog) + '/orders', { cache: 'no-store', signal })
  if (!Array.isArray(orders)) throw new Error('Invalid saved orders.')
  return orders.map(order => checked(order, catalog))
}
export async function fetchOrderHistory(catalog: PosCatalogContext, signal?: AbortSignal) {
  const orders = await apiRequest<SavedOrder[]>(posOwnerPath(catalog) + '/orders/history', { cache: 'no-store', signal })
  if (!Array.isArray(orders)) throw new Error('Invalid saved orders.')
  return orders.map(order => checked(order, catalog))
}
export async function createOrder(catalog: PosCatalogContext, body: CreateOrderRequest) {
  return checked(await apiRequest<SavedOrder>(posOwnerPath(catalog) + '/orders', { method: 'POST', body }), catalog)
}
export async function voidOrderUnit(catalog: PosCatalogContext, unit: SavedOrderUnit, reason = '') {
  if (unit.paymentStatus !== 'UNPAID') throw new Error('Select an unpaid portion.');
  const orders = await apiRequest<SavedOrder[]>(posOwnerPath(catalog) + '/orders/units/' + encodeURIComponent(unit.id) + '/void', {
    method: 'POST', body: { tableId: unit.tableId, version: unit.version, reason },
  })
  if (!Array.isArray(orders)) throw new Error('Invalid saved orders.')
  return orders.map(order => checked(order, catalog))
}
// The saved price includes extras. Reopen with the original manual base in cents.
export function savedBasePrice(unit: SavedOrderUnit) {
  return unit.options.reduce((base, option) => option.pricingMode === 'ADDITIONAL_PRICE'
    ? base - Math.round(option.price * 100) : base, Math.round(unit.price * 100))
}

export async function editSavedOrderUnit(catalog: PosCatalogContext, unit: SavedOrderUnit, item: OrderUnitRequest, quantity: number) {
  if (unit.paymentStatus !== 'UNPAID' || !Number.isInteger(quantity) || quantity < 1 || quantity > 500) throw new Error('Select an unpaid portion and a quantity from 1 to 500.')
  const orders = await apiRequest<SavedOrder[]>(posOwnerPath(catalog) + '/orders/units/' + encodeURIComponent(unit.id) + '/edit', {
    method: 'POST', body: { tableId: unit.tableId, version: unit.version, item, quantity },
  })
  if (!Array.isArray(orders)) throw new Error('Invalid saved orders.')
  return orders.map(order => checked(order, catalog))
}
export async function voidSavedOrder(catalog: PosCatalogContext, order: SavedOrder, reason: string) {
  const units = order.units.filter(unit => unit.paymentStatus === 'UNPAID')
  if (!units.length || !reason.trim() || units.some(unit => unit.tableId !== units[0].tableId)) throw new Error('Select an unpaid order and a void reason.')
  const orders = await apiRequest<SavedOrder[]>(posOwnerPath(catalog) + '/orders/' + encodeURIComponent(order.id) + '/void', {
    method: 'POST', body: { tableId: units[0].tableId, reason: reason.trim(), units: units.map(unit => ({ id: unit.id, version: unit.version })) },
  })
  if (!Array.isArray(orders)) throw new Error('Invalid saved orders.')
  return orders.map(order => checked(order, catalog))
}
export async function transferOrderUnit(catalog: PosCatalogContext, unit: SavedOrderUnit, toTableId: number) {
  return transferOrderUnits(catalog, [unit], toTableId)
}
export async function transferOrderUnits(catalog: PosCatalogContext, units: SavedOrderUnit[], toTableId: number, wholeTable = false) {
  if (!units.length || units.length > 500 || new Set(units.map(unit => unit.id)).size !== units.length
    || !Number.isSafeInteger(toTableId) || toTableId <= 0 || toTableId === units[0].tableId
    || units.some(unit => unit.tableId !== units[0].tableId || unit.paymentStatus !== 'UNPAID')) throw new Error('Select unpaid portions from one table and a different destination.')
  const orders = await apiRequest<SavedOrder[]>(posOwnerPath(catalog) + '/orders/transfer', {
    method: 'POST', body: { fromTableId: units[0].tableId, toTableId, units: units.map(unit => ({ id: unit.id, version: unit.version })), wholeTable },
  })
  if (!Array.isArray(orders)) throw new Error('Invalid saved orders.')
  return orders.map(order => checked(order, catalog))
}

type OrderLine = {
  source: { id: number; openItem?: boolean; allowNameOverride?: boolean }
  name: string
  price: number
  basePrice?: number
  selection?: Record<number, number[]>
  quantity: number
  remark?: string
}

export function orderUnitRequests(lines: OrderLine[]): OrderUnitRequest[] {
  const units: OrderUnitRequest[] = []
  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 500 || units.length + line.quantity > 500)
      throw new Error('An order can contain at most 500 portions.')
    if ((line.remark?.length ?? 0) > 500) throw new Error('Item remarks can contain at most 500 characters.')
    const overrides: Pick<OrderUnitRequest, 'openItemPrice' | 'openItemName'> = {}
    if (line.source.openItem) {
      // Prices stay in cents until the API boundary. Never send the subtotal as the base.
      const base = line.basePrice
      if (base === undefined || !Number.isSafeInteger(base) || base <= 0 || base > 999999999999) {
        throw new Error('Invalid open item price.')
      }
      overrides.openItemPrice = base / 100
      if (line.source.allowNameOverride) {
        if (!line.name.trim() || line.name.length > 150) throw new Error('Invalid open item name.')
        overrides.openItemName = line.name.trim()
      }
    }
    for (let i = 0; i < line.quantity; i++) units.push({ itemId: line.source.id, expectedPrice: line.price / 100,
      remark: line.remark?.trim() ?? '', ...overrides,
      selections: Object.entries(line.selection ?? {}).map(([id, ids]) => ({ classId: Number(id), optionIds: [...ids].sort((a, b) => a - b) })).sort((a, b) => a.classId - b.classId) })
  }
  return units
}
