import { groupOrderUnits } from './orderHistory'
import type { CheckoutUnit } from './paymentService'

export const checkoutLimit = 1000

export function checkoutOrders(units: CheckoutUnit[]) {
  const orders = new Map<string, CheckoutUnit[]>()
  for (const unit of units) {
    const order = orders.get(unit.orderId)
    if (order) order.push(unit)
    else orders.set(unit.orderId, [unit])
  }
  return [...orders].map(([id, portions]) => ({
    id, number: portions[0].orderNumber, groups: groupOrderUnits(portions),
  }))
}

export function selectPortions(selected: ReadonlySet<string>, group: CheckoutUnit[], count: number) {
  if (!Number.isInteger(count) || count < 0 || count > group.length) return selected
  const next = new Set(selected)
  // Identical portions still have distinct IDs. Keep the first N in the server's stable order.
  group.forEach(({ id }, index) => {
    if (index < count) next.add(id)
    else next.delete(id)
  })
  return next.size > checkoutLimit ? selected : next
}

export function checkoutSummary(units: CheckoutUnit[], selected: ReadonlySet<string>) {
  const portions = units.filter(unit => selected.has(unit.id))
  const dueCents = portions.reduce((sum, unit) => sum + Math.round(unit.price * 100), 0)
  return { portions, dueCents }
}
