import type { PosCatalogContext } from './posCatalogService'

export const tableBackgroundPath = (catalog: PosCatalogContext) =>
  `/api/pos-catalogs/${catalog.catalogId}/table-background`

export async function fetchTableBackground(catalog: PosCatalogContext, signal?: AbortSignal, original = false): Promise<Blob | null> {
  const response = await fetch(tableBackgroundPath(catalog) + (original ? '?original=true' : ''), { credentials: 'include', cache: 'no-store', signal })
  if (!response.ok) throw new Error('Could not load table background.')
  return response.status === 204 ? null : response.blob()
}

export async function saveTableBackground(catalog: PosCatalogContext, value: string, signal?: AbortSignal, original = false) {
  const blob = await (await fetch(value)).blob()
  const response = await fetch(tableBackgroundPath(catalog) + (original ? '?original=true' : ''), {
    method: 'PUT', credentials: 'include', headers: { 'Content-Type': blob.type }, body: blob, signal,
  })
  if (!response.ok) throw new Error('Could not save table background.')
}

export async function removeTableBackground(catalog: PosCatalogContext, signal?: AbortSignal) {
  const response = await fetch(tableBackgroundPath(catalog), { method: 'DELETE', credentials: 'include', signal })
  if (!response.ok) throw new Error('Could not remove table background.')
}
