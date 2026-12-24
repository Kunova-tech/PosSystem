type Quantities = Partial<Record<string, number>>

export type OrderDraft<T> = {
  quantities: Quantities
  configured: Record<string, T>
  note: string
}

export function replaceDraftLine(quantities: Quantities, oldId: string | null, newId: string, quantity: number) {
  const next = { ...quantities }
  if (oldId) delete next[oldId]
  next[newId] = (next[newId] ?? 0) + quantity
  return next
}

// Each table owns its configurations, even when two tables use the same modifier key.
export function configureDraftLine<T extends { id: string }>(draft: OrderDraft<T>, oldId: string | null, dish: T, quantity: number): OrderDraft<T> {
  const configured = { ...draft.configured }
  if (oldId && oldId !== dish.id) delete configured[oldId]
  configured[dish.id] = dish
  return { ...draft, configured, quantities: replaceDraftLine(draft.quantities, oldId, dish.id, quantity) }
}

export function removeDraftLine<T>(draft: OrderDraft<T>, id: string): OrderDraft<T> {
  const quantities = { ...draft.quantities }
  delete quantities[id]
  if (!(id in draft.configured)) return { ...draft, quantities }
  const configured = { ...draft.configured }
  delete configured[id]
  return { ...draft, quantities, configured }
}
