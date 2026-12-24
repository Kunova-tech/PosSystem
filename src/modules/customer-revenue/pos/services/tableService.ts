import { apiRequest } from '@/services/httpClient'
import { posOwnerPath, type PosCatalogContext } from './posCatalogService'

export type DiningTable = { id: number; name: string; seats: number; shape: 'ROUND' | 'SQUARE'; status: 'ACTIVE' | 'INACTIVE' }
export type TableDraft = Omit<DiningTable, 'id'>
const tablePath = (catalog: PosCatalogContext) => posOwnerPath(catalog) + '/tables'
export type TablePosition = { id: number; x: number; y: number }
export const fetchTablePositions = (catalog: PosCatalogContext, signal?: AbortSignal) =>
  apiRequest<TablePosition[]>(tablePath(catalog) + '/layout', { signal, cache: 'no-store' })
export const saveTablePositions = (catalog: PosCatalogContext, positions: TablePosition[]) =>
  apiRequest<TablePosition[]>(tablePath(catalog) + '/layout', { method: 'PUT', body: { positions } })
export const fetchTables = (catalog: PosCatalogContext, signal?: AbortSignal) =>
  apiRequest<DiningTable[]>(tablePath(catalog), { signal, cache: 'no-store' })
export const saveTable = (catalog: PosCatalogContext, draft: TableDraft, id?: number) =>
  apiRequest<DiningTable>(tablePath(catalog) + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: draft })
export const deleteTable = (catalog: PosCatalogContext, id: number) =>
  apiRequest<void>(tablePath(catalog) + '/' + id, { method: 'DELETE' })
