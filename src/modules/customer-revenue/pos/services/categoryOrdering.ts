type OrderedCategory = { id: string; parentId: string | null; displayOrder: number; status: 'active' | 'inactive' }

/** Check the full chain too, so legacy invalid hierarchies cannot gain children. */
export function isActiveCategoryParent(categories: readonly OrderedCategory[], parentId: string | null): boolean {
  const visited = new Set<string>()
  while (parentId !== null) {
    if (visited.has(parentId)) return false
    visited.add(parentId)
    const parent = categories.find(category => category.id === parentId)
    if (!parent || parent.status !== 'active') return false
    parentId = parent.parentId
  }
  return true
}

/** Moving a branch beneath itself would make the category tree circular. */
export function canMoveCategory(categories: readonly OrderedCategory[], sourceId: string, parentId: string | null): boolean {
  const source = categories.find(category => category.id === sourceId)
  if (!source || source.parentId === parentId || !isActiveCategoryParent(categories, parentId)) return false
  const visited = new Set<string>([sourceId])
  let ancestorId = parentId
  while (ancestorId !== null) {
    if (visited.has(ancestorId)) return false
    visited.add(ancestorId)
    const ancestor = categories.find(category => category.id === ancestorId)
    if (!ancestor) return false
    ancestorId = ancestor.parentId
  }
  return true
}

export type CategoryDrop = {
  parentId: string | null
  depth: number
  rowId: string
  edge: 'before' | 'after'
  position: { targetId: string; placement: 'before' | 'after' } | undefined
}

/** Project a tree insertion slot from vertical position and horizontal indentation. */
export function projectCategoryDrop(
  categories: readonly OrderedCategory[],
  visibleRows: readonly (OrderedCategory & { depth: number })[],
  sourceId: string,
  overId: string | null,
  after: boolean,
  requestedDepth: number,
): CategoryDrop | null {
  const source = categories.find(category => category.id === sourceId)
  if (!source || !Number.isFinite(requestedDepth)) return null
  const branch = new Set([sourceId])
  for (let size = 0; size !== branch.size;) {
    size = branch.size
    categories.forEach(category => { if (category.parentId && branch.has(category.parentId)) branch.add(category.id) })
  }
  if (overId && branch.has(overId)) return null
  const rows = visibleRows.filter(row => !branch.has(row.id))
  if (!rows.length) return null
  const overIndex = overId === null ? rows.length - 1 : rows.findIndex(row => row.id === overId)
  if (overIndex < 0) return null
  let slot = overId === null ? rows.length : overIndex + (after ? 1 : 0)
  // At the parent's level, its branch must stay together when inserting below it.
  if (after && requestedDepth <= rows[overIndex].depth) {
    while (slot < rows.length && rows[slot].depth > rows[overIndex].depth) slot++
  }
  const previous = rows[slot - 1]
  const next = rows[slot]
  const depth = Math.max(next?.depth ?? 0, Math.min(Math.max(0, Math.round(requestedDepth)), previous ? previous.depth + 1 : 0))
  const parent = depth === 0 ? undefined : rows.slice(0, slot).reverse().find(row => row.depth === depth - 1)
  if (depth > 0 && !parent) return null
  const parentId = parent?.id ?? null
  if (!isActiveCategoryParent(categories, parentId)) return null
  if (source.parentId !== parentId && !canMoveCategory(categories, sourceId, parentId)) return null
  const nextSibling = rows.slice(slot).find(row => row.depth <= depth)
  const previousSibling = rows.slice(0, slot).reverse().find(row => row.depth === depth && row.parentId === parentId)
  const position = nextSibling?.depth === depth && nextSibling.parentId === parentId
    ? { targetId: nextSibling.id, placement: 'before' as const }
    : previousSibling ? { targetId: previousSibling.id, placement: 'after' as const } : undefined
  return { parentId, depth, rowId: (next ?? previous).id, edge: next ? 'before' : 'after', position }
}

/** Return the complete sibling list without changing parent relationships. */
export function getReorderedSiblingIds(
  categories: readonly OrderedCategory[],
  sourceId: string,
  targetId: string,
  placement: 'before' | 'after',
): string[] | null {
  const source = categories.find(category => category.id === sourceId)
  const target = categories.find(category => category.id === targetId)
  if (!source || !target || sourceId === targetId || source.parentId !== target.parentId) return null

  const original = categories.filter(category => category.parentId === source.parentId)
    .sort((a, b) => a.displayOrder - b.displayOrder || Number(a.id) - Number(b.id))
    .map(category => category.id)
  const reordered = original.filter(id => id !== sourceId)
  const targetIndex = reordered.indexOf(targetId)
  reordered.splice(targetIndex + (placement === 'after' ? 1 : 0), 0, sourceId)
  return reordered.some((id, index) => id !== original[index]) ? reordered : null
}
