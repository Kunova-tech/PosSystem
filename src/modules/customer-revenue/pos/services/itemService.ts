import { ApiError, apiRequest } from '@/services/httpClient'
import { posOwnerPath, type PosCatalogContext } from './posCatalogService'

export type ItemStatus = 'ACTIVE' | 'INACTIVE'
export type ProductMode = 'ITEM' | 'CHOOSER' | 'COMBO'
export type PricingMode = 'ADDITIONAL_PRICE' | 'INCLUDED' | 'ITEM_PRICE'

export function isOpenItemPricingConflict(error: unknown) {
  return error instanceof ApiError && error.status === 409 && error.message === 'Open items cannot supply a chooser price.'
}

export type AssignmentRequest = {
  classId: number
  minSelection: number
  maxSelection: number
  displayOrder: number
  pricingMode: PricingMode
}
export type AssignmentResponse = AssignmentRequest & {
  id: number
  itemId: number
  catalogId: number
  required: boolean
}

export type ItemPriceResponse = {
  id: number
  catalogId: number
  itemId: number
  priceName: string
  sellingPrice: number
  isDefault: boolean
  createdAt: string
  updatedAt: string
}

export type ItemResponse = {
  id: number
  catalogId: number
  ownerCatalogId?: number
  assignmentCatalogId?: number
  ownerName?: string | null
  categoryId: number | null
  code: string
  name: string
  description: string
  longDescription: string | null
  shortDescription: string | null
  kitchenDescription: string | null
  barcode: string | null
  uomCode: string
  itemQuantity: number
  kitchenQueue: string | null
  weighingItem: boolean
  lotTracking: boolean
  openItem: boolean
  allowNameOverride?: boolean
  status: ItemStatus
  createdAt: string
  updatedAt: string
  prices: ItemPriceResponse[]
  hasImage?: boolean
  productMode: ProductMode
  classAssignments: AssignmentResponse[]
}

export type ItemPriceRequest = {
  id: number | null
  priceName: string
  sellingPrice: number
  isDefault: boolean
}

export type CreateItemRequest = Omit<ItemResponse, 'id' | 'catalogId' | 'ownerCatalogId' | 'assignmentCatalogId' | 'ownerName' | 'createdAt' | 'updatedAt' | 'status' | 'prices' | 'classAssignments' | 'hasImage'> & {
  prices: ItemPriceRequest[]
  classAssignments: AssignmentRequest[]
}
export type UpdateItemRequest = Omit<CreateItemRequest, 'productMode' | 'classAssignments'> & {
  status: ItemStatus
  expectedItemQuantity?: number
  productMode?: ProductMode
  classAssignments?: AssignmentRequest[]
}

function positiveId(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0
}

function itemPath(catalog: PosCatalogContext, itemId?: string): string {
  if (!positiveId(catalog.catalogId)) throw new Error('Select a valid POS catalog.')
  if (itemId !== undefined && (!/^[1-9]\d*$/.test(itemId) || !positiveId(Number(itemId)))) throw new Error('Select a valid item.')
  return `${posOwnerPath(catalog)}/items${itemId === undefined ? '' : `/${encodeURIComponent(itemId)}`}`
}

function assertItem(item: ItemResponse, catalog: PosCatalogContext, itemId?: string): void {
  const invalid = () => { throw new Error('Could not verify the selected catalog’s item data. Refresh the list.') }
  if (!item || !positiveId(item.id) || !positiveId(item.catalogId) || item.catalogId !== catalog.catalogId
    || (item.ownerCatalogId !== undefined && !positiveId(item.ownerCatalogId))
    || (itemId !== undefined && String(item.id) !== itemId)
    || (item.categoryId !== null && !positiveId(item.categoryId))
    || !['ACTIVE', 'INACTIVE'].includes(item.status)
    || !['code', 'name', 'description', 'uomCode'].every(key => typeof item[key as keyof ItemResponse] === 'string')
    || !item.name.trim() || item.name.length > 150
    || typeof item.itemQuantity !== 'number' || !Number.isFinite(item.itemQuantity)
    || item.itemQuantity < 0 || item.itemQuantity > 99999999999.999
    || Number(item.itemQuantity.toFixed(3)) !== item.itemQuantity
    || !['weighingItem', 'lotTracking', 'openItem'].every(key => typeof item[key as keyof ItemResponse] === 'boolean')
    || (item.allowNameOverride !== undefined && typeof item.allowNameOverride !== 'boolean')
    || (item.allowNameOverride && !item.openItem)
    || !['longDescription', 'shortDescription', 'kitchenDescription', 'barcode', 'kitchenQueue'].every(key => item[key as keyof ItemResponse] === null || typeof item[key as keyof ItemResponse] === 'string')
    || !Array.isArray(item.prices) || !item.prices.length) invalid()
  const ids = new Set<number>()
  for (const price of item.prices) {
    if (!price || !positiveId(price.id) || ids.has(price.id) || price.catalogId !== item.catalogId || price.itemId !== item.id
      || typeof price.priceName !== 'string' || !price.priceName.trim() || typeof price.isDefault !== 'boolean'
      || typeof price.sellingPrice !== 'number' || !Number.isFinite(price.sellingPrice)
      || price.sellingPrice < 0 || price.sellingPrice > 9999999999.99
      || Number(price.sellingPrice.toFixed(2)) !== price.sellingPrice) invalid()
    ids.add(price.id)
  }
  if (item.prices.filter(price => price.isDefault).length !== 1) invalid()
  if (!['ITEM', 'CHOOSER', 'COMBO'].includes(item.productMode) || !Array.isArray(item.classAssignments)) invalid()
  const classes = new Set<number>()
  const assignments = new Set<number>()
  let itemPrices = 0
  for (const row of item.classAssignments) {
    if (!row || !positiveId(row.id) || assignments.has(row.id) || row.catalogId !== (item.assignmentCatalogId ?? item.ownerCatalogId ?? catalog.catalogId)
      || row.itemId !== item.id || !positiveId(row.classId) || classes.has(row.classId)
      || ![row.minSelection, row.maxSelection, row.displayOrder].every(n => Number.isInteger(n) && n >= 0 && n <= 2147483647)
      || row.maxSelection < 1 || row.maxSelection < row.minSelection || row.required !== (row.minSelection > 0)
      || !['ITEM_PRICE', 'ADDITIONAL_PRICE', 'INCLUDED'].includes(row.pricingMode)) invalid()
    if (row.pricingMode === 'ITEM_PRICE') {
      if (row.minSelection !== 1 || row.maxSelection !== 1) invalid()
      itemPrices++
    }
    classes.add(row.classId)
    assignments.add(row.id)
  }
  if (itemPrices !== (item.productMode === 'CHOOSER' ? 1 : 0)
    || (item.productMode === 'CHOOSER' && item.prices.some(price => price.sellingPrice !== 0))) invalid()
}

export async function fetchItems(catalog: PosCatalogContext, signal?: AbortSignal): Promise<ItemResponse[]> {
  const result = await apiRequest<ItemResponse[]>(itemPath(catalog), { cache: 'no-store', signal })
  if (!Array.isArray(result)) throw new Error('Could not load items. Refresh the list.')
  result.forEach(item => assertItem(item, catalog))
  return result
}

export async function fetchItem(catalog: PosCatalogContext, itemId: string, signal?: AbortSignal): Promise<ItemResponse> {
  const result = await apiRequest<ItemResponse>(itemPath(catalog, itemId), { cache: 'no-store', signal })
  assertItem(result, catalog, itemId)
  return result
}

export async function createItem(catalog: PosCatalogContext, body: CreateItemRequest, signal?: AbortSignal): Promise<ItemResponse> {
  if (body.prices.some(price => price.id !== null)) throw new Error('New item prices cannot include existing price IDs.')
  const result = await apiRequest<ItemResponse>(itemPath(catalog), { method: 'POST', body, signal })
  assertItem(result, catalog)
  return result
}

export async function updateItem(catalog: PosCatalogContext, itemId: string, body: UpdateItemRequest, signal?: AbortSignal): Promise<ItemResponse> {
  const result = await apiRequest<ItemResponse>(itemPath(catalog, itemId), { method: 'PUT', body, signal })
  assertItem(result, catalog, itemId)
  return result
}

export async function deleteItem(catalog: PosCatalogContext, itemId: string, signal?: AbortSignal): Promise<void> {
  const result = await apiRequest<void>(itemPath(catalog, itemId), { method: 'DELETE', signal })
  if (result !== undefined) throw new Error('Could not confirm item deletion. Refresh the list.')
}

export function itemImagePath(catalog: PosCatalogContext, id: number): string {
  const path = itemPath(catalog, String(id)) + '/image'
  return typeof window !== 'undefined' && /^\/pos(?:\/|$)/.test(window.location?.pathname ?? '') ? path.replace('/api/', '/api/pos-runtime/') : path
}

export async function saveItemImage(catalog: PosCatalogContext, id: number, file: File, signal: AbortSignal) {
  const response = await fetch(itemImagePath(catalog, id), {
    method: 'PUT', credentials: 'include', headers: { 'Content-Type': file.type }, body: file, signal,
  })
  if (!response.ok) throw new Error('Could not upload item image.')
}

export async function removeItemImage(catalog: PosCatalogContext, id: number, signal: AbortSignal) {
  const response = await fetch(itemImagePath(catalog, id), { method: 'DELETE', credentials: 'include', signal })
  if (!response.ok) throw new Error('Could not remove item image.')
}


export type ItemCompanyListing = {
  catalogId: number
  enabled: boolean
  revision: number | null
  prices: CreateItemRequest['prices']
}

export function fetchItemCompanyListings(catalog: PosCatalogContext, id: number, signal: AbortSignal) {
  return apiRequest<ItemCompanyListing[]>(itemPath(catalog, String(id)) + '/companies', { cache: 'no-store', signal })
}

export function saveItemCompanyListings(catalog: PosCatalogContext, id: number, changes: ItemCompanyListing[], signal: AbortSignal) {
  return apiRequest<void>(itemPath(catalog, String(id)) + '/companies', { method: 'PUT', body: { changes }, signal })
}

export async function updateItemDetails(catalog: PosCatalogContext, itemId: string, body: UpdateItemRequest, signal: AbortSignal) {
  const result = await apiRequest<ItemResponse>(itemPath(catalog, itemId) + '/details', { method: 'PUT', body, signal })
  assertItem(result, catalog, itemId)
  return result
}


export async function updateCompanyItemStatus(catalog: PosCatalogContext, itemId: string, status: ItemStatus, signal: AbortSignal) {
  const result = await apiRequest<ItemResponse>(itemPath(catalog, itemId) + '/status', { method: 'PUT', body: { status }, signal })
  assertItem(result, catalog, itemId)
  return result
}
