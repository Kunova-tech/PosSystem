import type { AssignmentRequest, CreateItemRequest, ItemResponse, ItemStatus, ProductMode, UpdateItemRequest } from './itemService'
import type { ItemClass } from './itemClassService'

export type AssignmentDraft = {
  classId: number
  minSelection: string
  maxSelection: string
  pricingMode: AssignmentRequest['pricingMode']
}

export type PriceDraft = { key: string; id: number | null; priceName: string; amount: string; isDefault: boolean }
export type ItemDraft = {
  code: string
  name: string
  description: string
  longDescription: string
  shortDescription: string
  kitchenDescription: string
  barcode: string
  uomCode: string
  itemQuantity: string
  originalItemQuantity: number | null
  kitchenQueue: string
  categoryId: string
  weighingItem: boolean
  lotTracking: boolean
  openItem: boolean
  allowNameOverride: boolean
  status: ItemStatus
  prices: PriceDraft[]
  productMode: ProductMode
  classAssignments: AssignmentDraft[]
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

export function normalizeItemQuantity(value: string): string | null {
  const text = value.trim()
  if (!/^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(text)) return null
  const [integer, fraction = ''] = text.split('.')
  const whole = (integer || '0').replace(/^0+(?=\d)/, '')
  if (whole.length > 11) return null
  return `${whole}.${fraction.padEnd(3, '0')}`
}

export function newItemDraft(defaultPriceName = 'Regular'): ItemDraft {
  return {
    code: '', name: '', description: '', longDescription: '', shortDescription: '', kitchenDescription: '', barcode: '',
    uomCode: '', itemQuantity: '0', originalItemQuantity: null, kitchenQueue: '', categoryId: '', weighingItem: false, lotTracking: false, openItem: false, allowNameOverride: false, status: 'ACTIVE',
    prices: [{ key: 'new-0', id: null, priceName: defaultPriceName, amount: '', isDefault: true }],
    productMode: 'ITEM', classAssignments: [],
  }
}

export function itemToDraft(item: ItemResponse): ItemDraft {
  return {
    code: item.code, name: item.name, description: item.description, longDescription: item.longDescription ?? '',
    shortDescription: item.shortDescription ?? '', kitchenDescription: item.kitchenDescription ?? '', barcode: item.barcode ?? '',
    uomCode: item.uomCode, itemQuantity: String(item.itemQuantity), originalItemQuantity: item.itemQuantity,
    kitchenQueue: item.kitchenQueue ?? '', categoryId: item.categoryId === null ? '' : String(item.categoryId),
    weighingItem: item.weighingItem, lotTracking: item.lotTracking, openItem: item.openItem, allowNameOverride: item.allowNameOverride ?? false, status: item.status,
    productMode: item.productMode,
    classAssignments: item.classAssignments.map(row => ({
      classId: row.classId, minSelection: String(row.minSelection), maxSelection: String(row.maxSelection),
      pricingMode: row.pricingMode,
    })),
    prices: item.prices.map(price => ({ key: `price-${price.id}`, id: price.id, priceName: price.priceName, amount: price.sellingPrice.toFixed(2), isDefault: price.isDefault })),
  }
}

export function addAssignment(draft: ItemDraft, group: ItemClass): AssignmentDraft[] {
  const rows = draft.classAssignments
  if (group.status !== 'ACTIVE' || rows.some(row => row.classId === group.id)) return rows
  const chooser = draft.productMode === 'CHOOSER' && group.classType === 'ITEM'
    && !rows.some(row => row.pricingMode === 'ITEM_PRICE')
  return [...rows, {
    classId: group.id, minSelection: chooser ? '1' : '0', maxSelection: '1',
    pricingMode: chooser ? 'ITEM_PRICE' : 'ADDITIONAL_PRICE',
  }]
}

export function setChooserMain(draft: ItemDraft, group: ItemClass): AssignmentDraft[] {
  const rows = draft.classAssignments
  if (draft.productMode !== 'CHOOSER' || group.classType !== 'ITEM' || group.status !== 'ACTIVE'
    || !rows.some(row => row.classId === group.id && row.pricingMode !== 'ITEM_PRICE')) return rows

  // Update both roles together without removing or reordering either assignment.
  return rows.map(row => {
    if (row.classId === group.id) return { ...row, minSelection: '1', maxSelection: '1', pricingMode: 'ITEM_PRICE' }
    if (row.pricingMode === 'ITEM_PRICE') return { ...row, minSelection: '0', maxSelection: '1', pricingMode: 'ADDITIONAL_PRICE' }
    return row
  })
}

export function buildAssignments(draft: ItemDraft, classes?: Map<number, ItemClass>): AssignmentRequest[] {
  const seen = new Set<number>()
  let itemPrices = 0
  const rows = draft.classAssignments.map((row, index) => {
    const group = classes?.get(row.classId)
    if (!Number.isSafeInteger(row.classId) || row.classId < 1 || seen.has(row.classId) || (classes && !group)) {
      throw new ItemFormError('pos.invalidAssignment')
    }
    seen.add(row.classId)
    const values = [row.minSelection, row.maxSelection]
    const [minSelection, maxSelection] = values.map(Number)
    if (values.some(text => !/^\d+$/.test(text) || Number(text) > 2147483647)
      || maxSelection < 1 || maxSelection < minSelection) {
      throw new ItemFormError('pos.assignmentRange', { name: group?.name ?? row.classId })
    }
    if (row.pricingMode === 'ITEM_PRICE') {
      if (minSelection !== 1 || maxSelection !== 1 || group?.classType === 'REMARK') {
        throw new ItemFormError('pos.chooserRule')
      }
      itemPrices++
    } else if (!['INCLUDED', 'ADDITIONAL_PRICE'].includes(row.pricingMode)) {
      throw new ItemFormError('pos.invalidAssignment')
    }
    return { classId: row.classId, minSelection, maxSelection, displayOrder: index + 1, pricingMode: row.pricingMode }
  })
  if (draft.productMode === 'CHOOSER' && itemPrices !== 1) throw new ItemFormError('pos.chooserRule')
  if (draft.productMode !== 'CHOOSER' && itemPrices) throw new ItemFormError('pos.itemPriceOnlyChooser')
  return rows
}

type ItemFormRequest = CreateItemRequest & { status: ItemStatus; expectedItemQuantity?: number }

// A full assignment list replaces the existing links. Omit unchanged configuration on unrelated edits.
export function itemUpdateBody(body: ItemFormRequest, original: ItemResponse): UpdateItemRequest {
  const { productMode, classAssignments, ...fields } = body
  const unchanged = original.classAssignments.length === classAssignments.length && classAssignments.every((row, index) => {
    const old = original.classAssignments[index]
    return old.classId === row.classId && old.pricingMode === row.pricingMode && old.displayOrder === row.displayOrder
      && old.minSelection === row.minSelection && old.maxSelection === row.maxSelection
  })
  if (unchanged && productMode === original.productMode) return fields
  return body
}

export function buildItemRequest(draft: ItemDraft, classes?: Map<number, ItemClass>): ItemFormRequest {
  if (draft.productMode === 'CHOOSER' && draft.openItem) throw new ItemFormError('pos.chooserOpenConflict')
  const limits = { code: 50, name: 150, description: 150, longDescription: 255, shortDescription: 180, kitchenDescription: 300, barcode: 50, uomCode: 20, kitchenQueue: 50 } as const
  if (!draft.code.trim() || !draft.name.trim() || !draft.description.trim() || !draft.uomCode.trim()) throw new ItemFormError('pos.enterAnItemCodeNameDescriptionAndUOMCode')
  const itemQuantity = normalizeItemQuantity(draft.itemQuantity)
  if (itemQuantity === null) throw new ItemFormError('pos.itemQuantityInvalid')
  if (draft.originalItemQuantity !== null && (typeof draft.originalItemQuantity !== 'number'
    || normalizeItemQuantity(String(draft.originalItemQuantity)) === null)) throw new ItemFormError('pos.itemQuantityReopen')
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
    const amount = draft.productMode === 'CHOOSER' ? '0.00' : normalizeSellingPrice(price.amount)
    if (amount === null) throw new ItemFormError('pos.enterPricesFrom000To999999999999WithAtMostTwoDecimalPlaces')
    return { id: price.id, priceName, sellingPrice: Number(amount), isDefault: price.isDefault }
  })
  const optional = (value: string) => value.trim() || null
  return {
    code: draft.code.trim(), name: draft.name.trim(), description: draft.description.trim(), longDescription: optional(draft.longDescription),
    shortDescription: optional(draft.shortDescription), kitchenDescription: optional(draft.kitchenDescription), barcode: optional(draft.barcode),
    uomCode: draft.uomCode.trim(), itemQuantity: Number(itemQuantity),
    expectedItemQuantity: draft.originalItemQuantity ?? undefined,
    kitchenQueue: optional(draft.kitchenQueue), categoryId: draft.categoryId ? Number(draft.categoryId) : null,
    weighingItem: draft.weighingItem, lotTracking: draft.lotTracking, openItem: draft.openItem, allowNameOverride: draft.openItem && draft.allowNameOverride, status: draft.status, prices,
    productMode: draft.productMode, classAssignments: buildAssignments(draft, classes),
  }
}
