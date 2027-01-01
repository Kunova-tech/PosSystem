export type MenuCategory = { id: string; name: string; parentId: string | null }

export function categoryNavigation(categories: MenuCategory[], selectedId: string) {
  const byId = new Map(categories.map(category => [category.id, category]))
  const selected = byId.get(selectedId)
  const path: MenuCategory[] = []
  const visited = new Set<string>()
  let current = selected
  while (current && !visited.has(current.id)) {
    visited.add(current.id)
    path.unshift(current)
    current = current.parentId ? byId.get(current.parentId) : undefined
  }
  const hasChildren = categories.some(category => category.parentId === selected?.id)
  const parentId = selected ? (hasChildren ? selected.id : selected.parentId) : null
  const scope = parentId ? byId.get(parentId) : undefined
  const children = categories.filter(category => scope
    ? category.parentId === scope.id
    : category.parentId === null || !byId.has(category.parentId))
  const descendantIds = new Set<string>()
  if (selected) {
    const pending = [selected.id]
    while (pending.length) {
      const id = pending.pop()!
      if (descendantIds.has(id)) continue
      descendantIds.add(id)
      categories.filter(category => category.parentId === id).forEach(category => pending.push(category.id))
    }
  }
  return { path, scope, children, descendantIds }
}

export function matchesCategory(itemCategory: string, selected: string, directOnly: boolean, descendants: Set<string>) {
  return selected === '' || (directOnly ? itemCategory === selected : descendants.has(itemCategory))
}

export function categoriesWithItems<T extends { id: number; parentId: number | null }>(
  categories: T[],
  itemCategoryIds: Iterable<number | null>,
): T[] {
  const byId = new Map(categories.map(category => [category.id, category]))
  const visible = new Set<number>()
  for (const id of itemCategoryIds) {
    let category = id === null ? undefined : byId.get(id)
    while (category && !visible.has(category.id)) {
      visible.add(category.id)
      category = category.parentId === null ? undefined : byId.get(category.parentId)
    }
  }
  return categories.filter(category => visible.has(category.id))
}
