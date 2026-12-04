import { apiRequest } from '@/services/httpClient'

export type ItemStatus = 'ACTIVE' | 'INACTIVE'

export type ItemPriceResponse = {
  id: number
  companyId: number
  itemId: number
  priceName: string
  sellingPrice: number
  isDefault: boolean
  createdAt: string
  updatedAt: string
}

export type ItemResponse = {
  id: number
  companyId: number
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
  status: ItemStatus
  createdAt: string
  updatedAt: string
  prices: ItemPriceResponse[]
}

export type ItemPriceRequest = {
  id: number | null
  priceName: string
  sellingPrice: number
  isDefault: boolean
}

export type CreateItemRequest = Omit<ItemResponse, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'status' | 'prices'> & {
  prices: ItemPriceRequest[]
}
export type UpdateItemRequest = CreateItemRequest & { status: ItemStatus; expectedItemQuantity?: number }

function positiveId(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0
}

function itemPath(companyId: string, itemId?: string): string {
  if (!/^[1-9]\d*$/.test(companyId) || !positiveId(Number(companyId))) throw new Error('Select a valid company.')
  if (itemId !== undefined && (!/^[1-9]\d*$/.test(itemId) || !positiveId(Number(itemId)))) throw new Error('Select a valid item.')
  return `/api/companies/${companyId}/items${itemId === undefined ? '' : `/${itemId}`}`
}

function assertItem(item: ItemResponse, companyId: string, itemId?: string): void {
  const invalid = () => { throw new Error('Could not verify the selected company’s item data. Refresh the list.') }
  if (!item || !positiveId(item.id) || !positiveId(item.companyId) || String(item.companyId) !== companyId
    || (itemId !== undefined && String(item.id) !== itemId)
    || (item.categoryId !== null && !positiveId(item.categoryId))
    || !['ACTIVE', 'INACTIVE'].includes(item.status)
    || !['code', 'name', 'description', 'uomCode'].every(key => typeof item[key as keyof ItemResponse] === 'string')
    || !item.name.trim() || item.name.length > 150
    || typeof item.itemQuantity !== 'number' || !Number.isFinite(item.itemQuantity)
    || item.itemQuantity < 0 || item.itemQuantity > 99999999999.999
    || Number(item.itemQuantity.toFixed(3)) !== item.itemQuantity
    || !['weighingItem', 'lotTracking', 'openItem'].every(key => typeof item[key as keyof ItemResponse] === 'boolean')
    || !['longDescription', 'shortDescription', 'kitchenDescription', 'barcode', 'kitchenQueue'].every(key => item[key as keyof ItemResponse] === null || typeof item[key as keyof ItemResponse] === 'string')
    || !Array.isArray(item.prices) || !item.prices.length) invalid()
  const ids = new Set<number>()
  for (const price of item.prices) {
    if (!price || !positiveId(price.id) || ids.has(price.id) || price.companyId !== item.companyId || price.itemId !== item.id
      || typeof price.priceName !== 'string' || !price.priceName.trim() || typeof price.isDefault !== 'boolean'
      || typeof price.sellingPrice !== 'number' || !Number.isFinite(price.sellingPrice)
      || price.sellingPrice < 0 || price.sellingPrice > 9999999999.99
      || Number(price.sellingPrice.toFixed(2)) !== price.sellingPrice) invalid()
    ids.add(price.id)
  }
  if (item.prices.filter(price => price.isDefault).length !== 1) invalid()
}

export async function fetchItems(companyId: string, signal?: AbortSignal): Promise<ItemResponse[]> {
  const result = await apiRequest<ItemResponse[]>(itemPath(companyId), { cache: 'no-store', signal })
  if (!Array.isArray(result)) throw new Error('Could not load items. Refresh the list.')
  result.forEach(item => assertItem(item, companyId))
  return result
}

export async function fetchItem(companyId: string, itemId: string, signal?: AbortSignal): Promise<ItemResponse> {
  const result = await apiRequest<ItemResponse>(itemPath(companyId, itemId), { cache: 'no-store', signal })
  assertItem(result, companyId, itemId)
  return result
}

export async function createItem(companyId: string, body: CreateItemRequest, signal?: AbortSignal): Promise<ItemResponse> {
  if (body.prices.some(price => price.id !== null)) throw new Error('New item prices cannot include existing price IDs.')
  const result = await apiRequest<ItemResponse>(itemPath(companyId), { method: 'POST', body, signal })
  assertItem(result, companyId)
  return result
}

export async function updateItem(companyId: string, itemId: string, body: UpdateItemRequest, signal?: AbortSignal): Promise<ItemResponse> {
  const result = await apiRequest<ItemResponse>(itemPath(companyId, itemId), { method: 'PUT', body, signal })
  assertItem(result, companyId, itemId)
  return result
}

export async function deleteItem(companyId: string, itemId: string, signal?: AbortSignal): Promise<void> {
  const result = await apiRequest<void>(itemPath(companyId, itemId), { method: 'DELETE', signal })
  if (result !== undefined) throw new Error('Could not confirm item deletion. Refresh the list.')
}
