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

/** Validation stays independent of React; the form translates keys in the active locale. */
export class ItemFormError extends Error {
  readonly values: Record<string, string | number>

  constructor(key: string, values: Record<string, string | number> = {}) {
    super(key)
    this.name = 'ItemFormError'
    this.values = values
  }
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

export function newItemDraft(defaultPriceName = 'Regular'): ItemDraft {
  return {
    code: '', description: '', longDescription: '', shortDescription: '', kitchenDescription: '', barcode: '',
    uomCode: '', kitchenQueue: '', categoryId: '', weighingItem: false, lotTracking: false, openItem: false, status: 'ACTIVE',
    prices: [{ key: 'new-0', id: null, priceName: defaultPriceName, amount: '', isDefault: true }],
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
  if (!draft.code.trim() || !draft.description.trim() || !draft.uomCode.trim()) throw new ItemFormError('pos.enterAnItemCodeDescriptionAndUOMCode')
  for (const [field, max] of Object.entries(limits)) {
    if (draft[field as keyof typeof limits].length > max) throw new ItemFormError('pos.itemFieldLimit', { max })
  }
  if (!['ACTIVE', 'INACTIVE'].includes(draft.status)) throw new ItemFormError('pos.selectAValidItemStatus')
  if (draft.categoryId && (!/^[1-9]\d*$/.test(draft.categoryId) || !Number.isSafeInteger(Number(draft.categoryId)))) throw new ItemFormError('pos.selectAValidCategory')
  if (!draft.prices.length) throw new ItemFormError('pos.addAtLeastOneSellingPrice')
  if (draft.prices.filter(price => price.isDefault).length !== 1) throw new ItemFormError('pos.chooseExactlyOneDefaultPrice')
  const names = new Set<string>()
  const ids = new Set<number>()
  const prices = draft.prices.map(price => {
    const priceName = price.priceName.trim()
    if (!priceName || price.priceName.length > 50) throw new ItemFormError('pos.eachPriceNeedsANameOf50CharactersOrFewer')
    const key = priceName.toLowerCase()
    if (names.has(key)) throw new ItemFormError('pos.priceNamesMustBeUniqueWithinThisItem')
    names.add(key)
    if (price.id !== null) {
      if (!Number.isSafeInteger(price.id) || price.id <= 0 || ids.has(price.id)) throw new ItemFormError('pos.couldNotVerifyThePriceIDsReopenTheItem')
      ids.add(price.id)
    }
    const amount = normalizeSellingPrice(price.amount)
    if (amount === null) throw new ItemFormError('pos.enterPricesFrom000To999999999999WithAtMostTwoDecimalPlaces')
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
