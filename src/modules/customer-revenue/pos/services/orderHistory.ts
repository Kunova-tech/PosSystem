import type { SavedOrder, SavedOrderUnit } from './orderService'

export type OrderStatusFilter = 'all' | 'NON_VOIDED' | 'UNPAID' | 'PAID' | 'VOIDED'

type GroupableUnit = Pick<SavedOrderUnit, 'orderId' | 'itemId' | 'code' | 'name' | 'price' | 'remark' | 'options'>
  & Partial<Pick<SavedOrderUnit, 'tableId' | 'paymentStatus' | 'kitchenStatus' | 'voidReason'>>

export function groupOrderUnits<T extends GroupableUnit>(units: T[], scope: 'order' | 'receipt' = 'order') {
  const groups = new Map<string, { unit: T; units: T[] }>()
  for (const unit of units) {
    const options = unit.options.map(option => [option.classId, option.optionId, option.itemId, option.className, option.name, option.pricingMode, option.price])
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    const key = JSON.stringify([scope === 'order' ? unit.orderId : null, unit.itemId, unit.code, unit.name, unit.price, unit.tableId,
      unit.paymentStatus, unit.kitchenStatus, unit.remark ?? '', unit.voidReason ?? '', options])
    const existing = groups.get(key)
    if (existing) existing.units.push(unit)
    else groups.set(key, { unit, units: [unit] })
  }
  return [...groups.values()]
}

export function filterOrderHistory(orders: SavedOrder[], status: OrderStatusFilter): SavedOrder[] {
  return orders.filter(order => {
    const active = order.units.filter(unit => unit.paymentStatus !== 'VOIDED')
    if (status === 'all') return order.units.length > 0
    if (status === 'NON_VOIDED') return active.length > 0
    if (status === 'UNPAID') return active.some(unit => unit.paymentStatus === 'UNPAID')
    if (status === 'PAID') return active.length > 0 && active.every(unit => unit.paymentStatus === 'PAID')
    return order.units.length > 0 && active.length === 0
  }).map(order => {
    const active = order.units.filter(unit => unit.paymentStatus !== 'VOIDED')
    return { ...order, units: active.length ? active : order.units }
  })
}
