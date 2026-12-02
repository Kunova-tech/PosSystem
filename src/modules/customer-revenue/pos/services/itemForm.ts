import type { ItemResponse, ItemStatus, UpdateItemRequest } from './itemService'

export type PriceDraft = { key: string; id: number | null; priceName: string; amount: string; isDefault: boolean }
export type ItemDraft = {
  code: string
  description: string
  longDescription: string
  shortDescription: string
  kitchenDescription: string
  barcode: string
  uomCode: string
  kitchenQueue: string
  categoryId: string
  weighingItem: boolean
  lotTracking: boolean
  openItem: boolean
  status: ItemStatus
  prices: PriceDraft[]
}

/** Keep amounts as decimal text while editing; never round invalid input into a valid price. */
export function normalizeSellingPrice(value: string): string | null {
  const text = value.trim()
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(text)) return null
  const [integer, fraction = ''] = text.split('.')
  const whole = (integer || '0').replace(/^0+(?=\d)/, '')
  if (whole.length > 10) return null
  return `${whole}.${fraction.padEnd(2, '0')}`
}

export function newItemDraft(): ItemDraft {
  return {
    code: '', description: '', longDescription: '', shortDescription: '', kitchenDescription: '', barcode: '',
    uomCode: '', kitchenQueue: '', categoryId: '', weighingItem: false, lotTracking: false, openItem: false, status: 'ACTIVE',
    prices: [{ key: 'new-0', id: null, priceName: 'Regular', amount: '', isDefault: true }],
  }
}

export function itemToDraft(item: ItemResponse): ItemDraft {
  return {
    code: item.code, description: item.description, longDescription: item.longDescription ?? '',
    shortDescription: item.shortDescription ?? '', kitchenDescription: item.kitchenDescription ?? '', barcode: item.barcode ?? '',
    uomCode: item.uomCode, kitchenQueue: item.kitchenQueue ?? '', categoryId: item.categoryId === null ? '' : String(item.categoryId),
    weighingItem: item.weighingItem, lotTracking: item.lotTracking, openItem: item.openItem, status: item.status,
    prices: item.prices.map(price => ({ key: `price-${price.id}`, id: price.id, priceName: price.priceName, amount: price.sellingPrice.toFixed(2), isDefault: price.isDefault })),
  }
}

export function buildItemRequest(draft: ItemDraft): UpdateItemRequest {
  const limits = { code: 50, description: 150, longDescription: 10000, shortDescription: 180, kitchenDescription: 300, barcode: 50, uomCode: 20, kitchenQueue: 50 } as const
  if (!draft.code.trim() || !draft.description.trim() || !draft.uomCode.trim()) throw new Error('Enter an item code, description and UOM code.')
  for (const [field, max] of Object.entries(limits)) {
    if (draft[field as keyof typeof limits].length > max) throw new Error(`One of the item fields exceeds its ${max}-character limit.`)
  }
  if (!['ACTIVE', 'INACTIVE'].includes(draft.status)) throw new Error('Select a valid item status.')
  if (draft.categoryId && (!/^[1-9]\d*$/.test(draft.categoryId) || !Number.isSafeInteger(Number(draft.categoryId)))) throw new Error('Select a valid category.')
  if (!draft.prices.length) throw new Error('Add at least one selling price.')
  if (draft.prices.filter(price => price.isDefault).length !== 1) throw new Error('Choose exactly one default price.')
  const names = new Set<string>()
  const ids = new Set<number>()
  const prices = draft.prices.map(price => {
    const priceName = price.priceName.trim()
    if (!priceName || price.priceName.length > 50) throw new Error('Each price needs a name of 50 characters or fewer.')
    const key = priceName.toLowerCase()
    if (names.has(key)) throw new Error('Price names must be unique within this item.')
    names.add(key)
    if (price.id !== null) {
      if (!Number.isSafeInteger(price.id) || price.id <= 0 || ids.has(price.id)) throw new Error('Could not verify the price IDs. Reopen the item.')
      ids.add(price.id)
    }
    const amount = normalizeSellingPrice(price.amount)
    if (amount === null) throw new Error('Enter prices from 0.00 to 9999999999.99, with at most two decimal places.')
    return { id: price.id, priceName, sellingPrice: Number(amount), isDefault: price.isDefault }
  })
  const optional = (value: string) => value.trim() || null
  return {
    code: draft.code.trim(), description: draft.description.trim(), longDescription: optional(draft.longDescription),
    shortDescription: optional(draft.shortDescription), kitchenDescription: optional(draft.kitchenDescription), barcode: optional(draft.barcode),
    uomCode: draft.uomCode.trim(), kitchenQueue: optional(draft.kitchenQueue), categoryId: draft.categoryId ? Number(draft.categoryId) : null,
    weighingItem: draft.weighingItem, lotTracking: draft.lotTracking, openItem: draft.openItem, status: draft.status, prices,
  }
}
