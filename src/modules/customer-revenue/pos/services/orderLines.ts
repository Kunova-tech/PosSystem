export function replaceDraftLine(quantities: Partial<Record<string, number>>, oldId: string | null, newId: string, quantity: number) {
  const next = { ...quantities }
  if (oldId) delete next[oldId]
  next[newId] = (next[newId] ?? 0) + quantity
  return next
}
