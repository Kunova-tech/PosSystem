import type { AssignmentResponse, ItemResponse } from './itemService'
import type { ClassDetail } from './itemClassService'

export type ModifierGroup = { assignment: AssignmentResponse; detail: ClassDetail }
export type ModifierSelection = Record<number, number[]>

export function modifierOptions(group: ModifierGroup, items: ItemResponse[]) {
  return group.detail.options.filter(option => option.status === 'ACTIVE' &&
    (option.itemId === null ? group.assignment.pricingMode !== 'ITEM_PRICE'
      : items.some(item => item.id === option.itemId && item.status === 'ACTIVE'
        && (group.assignment.pricingMode !== 'ITEM_PRICE' || !item.openItem))))
    .sort((a, b) => a.displayOrder - b.displayOrder || a.id - b.id)
}

export function customizeItem(item: ItemResponse, groups: ModifierGroup[], selection: ModifierSelection, items: ItemResponse[], openBase?: number) {
  let price = Math.round(item.prices.find(row => row.isDefault)!.sellingPrice * 100)
  let extras = 0
  const labels: string[] = []
  const keys: string[] = []
  let valid = groups.length === item.classAssignments.length
  for (const group of groups) {
    const { assignment, detail } = group
    const ids = selection[detail.id] ?? []
    const options = modifierOptions(group, items)
    if (detail.status !== 'ACTIVE' || new Set(ids).size !== ids.length || ids.length < assignment.minSelection || ids.length > assignment.maxSelection || ids.some(id => !options.some(option => option.id === id))) valid = false
    for (const option of options.filter(option => ids.includes(option.id))) {
      const subitem = items.find(row => row.id === option.itemId)
      labels.push(`${detail.name}: ${option.remarkText ?? subitem?.name ?? ''}`)
      if (assignment.pricingMode === 'ITEM_PRICE') {
        if (!subitem) valid = false
        else price = Math.round(subitem.prices.find(row => row.isDefault)!.sellingPrice * 100)
      } else if (assignment.pricingMode === 'ADDITIONAL_PRICE') extras += Math.round(option.additionalPrice * 100)
    }
    keys.push(`${detail.id}:${[...ids].sort((a, b) => a - b).join(',')}`)
  }
  if (item.openItem && item.productMode !== 'CHOOSER' && openBase !== undefined) price = openBase
  return { valid, basePrice: price, price: price + extras, labels, selection: Object.fromEntries(Object.entries(selection).map(([id, ids]) => [id, [...ids]])), key: `${item.id}|${keys.sort().join('|')}` }
}
