import { apiRequest } from '@/services/httpClient'

export type CategoryResponse = {
  id: number
  companyId: number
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

function categoryPath(companyId: string): string {
  if (!/^[1-9]\d*$/.test(companyId)) {
    throw new Error('Select a company first.')
  }

  return `/api/companies/${encodeURIComponent(companyId)}/categories`
}

export function fetchCategories(
  companyId: string,
  signal?: AbortSignal,
): Promise<CategoryResponse[]> {
  return apiRequest<CategoryResponse[]>(
    categoryPath(companyId),
    {
      cache: 'no-store',
      signal,
    },
  )
}

export function createCategory(
  companyId: string,
  body: CreateCategoryRequest,
  signal?: AbortSignal,
): Promise<CategoryResponse> {
  return apiRequest<CategoryResponse>(
    categoryPath(companyId),
    {
      method: 'POST',
      body,
      signal,
    },
  )
}

export function updateCategory(
  companyId: string,
  categoryId: string,
  body: UpdateCategoryRequest,
  signal?: AbortSignal,
): Promise<CategoryResponse> {
  if (!/^[1-9]\d*$/.test(categoryId)) {
    throw new Error('Select a valid category.')
  }

  return apiRequest<CategoryResponse>(
    `${categoryPath(companyId)}/${encodeURIComponent(categoryId)}`,
    { method: 'PUT', body, signal },
  )
}
