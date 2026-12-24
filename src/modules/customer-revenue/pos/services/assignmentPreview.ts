import type { ClassDetail } from './itemClassService'
import type { AssignmentRequest, ItemResponse } from './itemService'
import { normalizeSellingPrice, type ItemDraft } from './itemForm'

export type PreviewSelection = Record<number, number[]>

export function previewOptions(group: ClassDetail, row: AssignmentRequest, items: Map<number, ItemResponse>) {
  if (group.status !== 'ACTIVE') return []
  return group.options.filter(option => option.status === 'ACTIVE')
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .flatMap(option => {
      const item = option.itemId === null ? undefined : items.get(option.itemId)
      if (option.itemId !== null && (!item || item.status !== 'ACTIVE' || item.catalogId !== group.catalogId)) return []
      if (row.pricingMode === 'ITEM_PRICE' && item?.openItem) return []
      const amount = row.pricingMode === 'ITEM_PRICE'
        ? item?.prices.find(price => price.isDefault)?.sellingPrice
        : row.pricingMode === 'INCLUDED' ? 0 : option.additionalPrice
      if (amount === undefined) return []
      return [{ id: option.id, label: item?.name ?? option.remarkText!, cents: Math.round(amount * 100) }]
    })
}

export type PreviewGroup = AssignmentRequest & {
  name: string
  options: ReturnType<typeof previewOptions>
}

// The chooser's selected item supplies its entire base. Only the preview uses default prices.
export function previewTotal(draft: ItemDraft, groups: PreviewGroup[], selected: PreviewSelection) {
  const base = draft.productMode === 'CHOOSER' ? '0' : normalizeSellingPrice(draft.prices.find(price => price.isDefault)?.amount ?? '')
  if (base === null) return 'pos.previewPriceMissing'
  let cents = Math.round(Number(base) * 100)
  for (const group of groups) {
    const ids = selected[group.classId] ?? []
    const options = group.options.filter(option => ids.includes(option.id))
    if (options.length < group.minSelection || options.length > group.maxSelection) return 'pos.previewPending'
    for (const option of options) cents += option.cents
  }
  return cents / 100
}
