import { apiRequest } from '@/services/httpClient'
import {
  posOwnerPath,
  type PosCatalogContext,
} from './posCatalogService'

export type CategoryResponse = {
  id: number
  catalogId: number
  parentId: number | null
  code: string
  name: string
  description: string | null
  itemPrefix: string | null
  displayOrder: number
  status: 'ACTIVE' | 'INACTIVE'
  createdAt: string
  updatedAt: string
}

export type CreateCategoryRequest = {
  code: string
  name: string
  description: string | null
  itemPrefix: string | null
  parentId: number | null
}

export type UpdateCategoryRequest = CreateCategoryRequest & {
  status: CategoryResponse['status']
}

export type ReorderCategoriesRequest = {
  parentId: number | null
  orderedIds: number[]
}

export function reorderCategories(
  catalog: PosCatalogContext,
  body: ReorderCategoriesRequest,
  signal?: AbortSignal,
): Promise<CategoryResponse[]> {
  if ((body.parentId !== null && (!Number.isSafeInteger(body.parentId) || body.parentId <= 0))
    || body.orderedIds.some(id => !Number.isSafeInteger(id) || id <= 0)
    || new Set(body.orderedIds).size !== body.orderedIds.length) {
    throw new Error('Invalid category order. Refresh the list before trying again.')
  }
  return apiRequest<CategoryResponse[]>(`${categoryPath(catalog)}/order`, {
    method: 'PUT', body, signal,
  })
}

function categoryPath(catalog: PosCatalogContext): string {
  if (
    !Number.isSafeInteger(catalog.catalogId)
    || catalog.catalogId <= 0
  ) {
    throw new Error('Select a valid POS catalog.')
  }

  return `${posOwnerPath(catalog)}/categories`
}

export function categoryImagePath(catalog: PosCatalogContext, categoryId: string): string {
  if (!/^[1-9]\d*$/.test(categoryId)) throw new Error('Select a valid category.')
  const path = `${categoryPath(catalog)}/${encodeURIComponent(categoryId)}/image`
  return typeof window !== 'undefined' && /^\/pos(?:\/|$)/.test(window.location?.pathname ?? '') ? path.replace('/api/', '/api/pos-runtime/') : path
}

export async function saveCategoryImage(catalog: PosCatalogContext, categoryId: string, file: File, signal: AbortSignal): Promise<void> {
  const response = await fetch(categoryImagePath(catalog, categoryId), {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': file.type },
    body: file,
    signal,
  })
  if (!response.ok) throw new Error('Could not save the category image.')
}

export function fetchCategories(
  catalog: PosCatalogContext,
  signal?: AbortSignal,
): Promise<CategoryResponse[]> {
  return apiRequest<CategoryResponse[]>(
    categoryPath(catalog),
    {
      cache: 'no-store',
      signal,
    },
  )
}

export function createCategory(
  catalog: PosCatalogContext,
  body: CreateCategoryRequest,
  signal?: AbortSignal,
): Promise<CategoryResponse> {
  return apiRequest<CategoryResponse>(
    categoryPath(catalog),
    {
      method: 'POST',
      body,
      signal,
    },
  )
}

export function updateCategory(
  catalog: PosCatalogContext,
  categoryId: string,
  body: UpdateCategoryRequest,
  signal?: AbortSignal,
): Promise<CategoryResponse> {
  if (!/^[1-9]\d*$/.test(categoryId)) {
    throw new Error('Select a valid category.')
  }

  return apiRequest<CategoryResponse>(
    `${categoryPath(catalog)}/${encodeURIComponent(categoryId)}`,
    { method: 'PUT', body, signal },
  )
}

export function deleteCategory(
  catalog: PosCatalogContext,
  categoryId: string,
  signal?: AbortSignal,
): Promise<void> {
  if (!/^[1-9]\d*$/.test(categoryId)) {
    throw new Error('Select a valid category.')
  }

  return apiRequest<void>(
    `${categoryPath(catalog)}/${encodeURIComponent(categoryId)}`,
    { method: 'DELETE', signal },
  )
}

export async function removeCategoryImage(catalog: PosCatalogContext, id: string, signal: AbortSignal) {
  const response = await fetch(categoryImagePath(catalog, id), { method: 'DELETE', credentials: 'include', signal })
  if (!response.ok) throw new Error('Could not remove category image.')
}
