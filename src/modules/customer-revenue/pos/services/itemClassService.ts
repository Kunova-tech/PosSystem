import { apiRequest } from '@/services/httpClient'
import { posOwnerPath, type PosCatalogContext } from './posCatalogService'
import type { ItemStatus } from './itemService'

export type ClassType = 'ITEM' | 'REMARK'
type CatalogRow = { id: number; catalogId: number; code: string; name: string }
export type SelectableItem = CatalogRow
export type ItemClass = CatalogRow & {
  classType: ClassType
  description: string | null
  status: ItemStatus
}
export type ItemClassSummary = ItemClass & { optionCount?: number }
export type OptionRequest = {
  id: number | null
  itemId: number | null
  remarkText: string | null
  additionalPrice: number
  displayOrder: number
  status: ItemStatus
}
export type ClassRequest = Omit<ItemClass, 'id' | 'catalogId'> & { options: OptionRequest[] }
export type ClassDetail = ItemClass & {
  options: (OptionRequest & { id: number; classId: number; catalogId: number })[]
}

function positive(value: number) {
  return Number.isSafeInteger(value) && value > 0
}

function path(catalog: PosCatalogContext, id?: number) {
  if (!positive(catalog.catalogId) || (id !== undefined && !positive(id))) throw new Error('Invalid catalog or class.')
  return posOwnerPath(catalog) + '/item-classes' + (id === undefined ? '' : '/' + id)
}

function validRow(row: CatalogRow, catalog: PosCatalogContext) {
  return row && positive(row.id) && row.catalogId === catalog.catalogId
    && typeof row.code === 'string' && typeof row.name === 'string'
}

function validClass(row: ItemClass, catalog: PosCatalogContext) {
  return validRow(row, catalog) && ['ITEM', 'REMARK'].includes(row.classType)
    && ['ACTIVE', 'INACTIVE'].includes(row.status)
    && (row.description === null || typeof row.description === 'string')
}

function checkedDetail(row: ClassDetail, catalog: PosCatalogContext, id?: number) {
  const seen = new Set<number>()
  if (!validClass(row, catalog) || (id !== undefined && row.id !== id) || !Array.isArray(row.options)) {
    throw new Error('Invalid class response.')
  }
  for (const option of row.options) {
    if (!option || !positive(option.id) || seen.has(option.id) || option.catalogId !== catalog.catalogId
      || option.classId !== row.id || !['ACTIVE', 'INACTIVE'].includes(option.status)
      || !Number.isInteger(option.displayOrder) || option.displayOrder < 0 || option.displayOrder > 2147483647
      || !Number.isFinite(option.additionalPrice) || option.additionalPrice < 0 || option.additionalPrice > 9999999999.99
      || Number(option.additionalPrice.toFixed(2)) !== option.additionalPrice
      || (row.classType === 'ITEM'
        ? option.itemId === null || !positive(option.itemId) || option.remarkText !== null
        : option.itemId !== null || typeof option.remarkText !== 'string' || !option.remarkText.trim())) {
      throw new Error('Invalid class option.')
    }
    seen.add(option.id)
  }
  return row
}

export async function fetchItemClasses(catalog: PosCatalogContext, signal: AbortSignal) {
  const rows = await apiRequest<ItemClassSummary[]>(path(catalog), { cache: 'no-store', signal })
  if (!Array.isArray(rows) || !rows.every(row => validClass(row, catalog))) throw new Error('Invalid classes.')
  return rows
}

export async function fetchSelectableItems(catalog: PosCatalogContext, signal: AbortSignal) {
  const rows = await apiRequest<SelectableItem[]>(path(catalog) + '/selectable-items', { cache: 'no-store', signal })
  if (!Array.isArray(rows) || !rows.every(row => validRow(row, catalog))) throw new Error('Invalid items.')
  return rows
}

export async function fetchItemClass(catalog: PosCatalogContext, id: number, signal: AbortSignal) {
  return checkedDetail(await apiRequest<ClassDetail>(path(catalog, id), { cache: 'no-store', signal }), catalog, id)
}

export async function saveItemClass(catalog: PosCatalogContext, id: number | undefined, request: ClassRequest, signal: AbortSignal) {
  const { status, ...fields } = request
  const result = await apiRequest<ClassDetail>(path(catalog, id), {
    method: id === undefined ? 'POST' : 'PUT', body: id === undefined ? fields : { ...fields, status }, signal,
  })
  return checkedDetail(result, catalog, id)
}

export function deleteItemClass(catalog: PosCatalogContext, id: number, signal: AbortSignal) {
  return apiRequest<void>(path(catalog, id), { method: 'DELETE', signal })
}
