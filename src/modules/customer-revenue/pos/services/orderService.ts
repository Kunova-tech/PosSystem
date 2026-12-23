import { apiRequest } from '@/services/httpClient'
import { posOwnerPath, type PosCatalogContext } from './posCatalogService'

export type OrderSelection = { classId: number; optionIds: number[] }
export type OrderUnitRequest = { itemId: number; expectedPrice: number; selections: OrderSelection[] }
export type CreateOrderRequest = { requestKey: string; tableId: number; note: string; units: OrderUnitRequest[] }
export type SavedOrderUnit = {
  id: string; number: number; orderId: string; itemId: number; code: string; name: string; price: number; tableId: number
  paymentStatus: 'UNPAID' | 'PAID'; kitchenStatus: 'PENDING' | 'PREPARING' | 'READY' | 'SERVED'; version: number
  options: { classId: number; optionId: number; itemId: number | null; className: string; name: string; pricingMode: string; price: number }[]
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
export async function createOrder(catalog: PosCatalogContext, body: CreateOrderRequest) {
  return checked(await apiRequest<SavedOrder>(posOwnerPath(catalog) + '/orders', { method: 'POST', body }), catalog)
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

export function orderUnitRequests(lines: { source: { id: number }; price: number; selection?: Record<number, number[]>; quantity: number }[]): OrderUnitRequest[] {
  const units: OrderUnitRequest[] = []
  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 500 || units.length + line.quantity > 500)
      throw new Error('An order can contain at most 500 portions.')
    for (let i = 0; i < line.quantity; i++) units.push({ itemId: line.source.id, expectedPrice: line.price / 100,
      selections: Object.entries(line.selection ?? {}).map(([id, ids]) => ({ classId: Number(id), optionIds: [...ids].sort((a, b) => a - b) })).sort((a, b) => a.classId - b.classId) })
  }
  return units
}
