import { apiRequest } from '@/services/httpClient'
import {
  posOwnerPath,
  type PosCatalogContext,
} from './posCatalogService'

function positiveId(value: string): boolean {
  return /^[1-9]\d*$/.test(value)
    && Number.isSafeInteger(Number(value))
}

async function generateCode(
  catalog: PosCatalogContext,
  kind: 'categories' | 'items',
  categoryId: string,
  signal?: AbortSignal,
): Promise<string> {
  if (
    !Number.isSafeInteger(catalog.catalogId)
    || catalog.catalogId <= 0
    || (categoryId && !positiveId(categoryId))
  ) {
    throw new Error('Invalid code generation request.')
  }

  const result = await apiRequest<{ code: string }>(
    `${posOwnerPath(catalog)}/${kind}/generate-code`,
    {
      method: 'POST',
      signal,
      body: kind === 'items'
        ? { categoryId: categoryId ? Number(categoryId) : null }
        : undefined,
    },
  )

  if (
    !result
    || typeof result.code !== 'string'
    || !result.code.trim()
    || result.code.length > 50
  ) {
    throw new Error('Invalid generated code.')
  }

  return result.code
}

export function generateCategoryCode(
  catalog: PosCatalogContext,
  signal?: AbortSignal,
): Promise<string> {
  return generateCode(catalog, 'categories', '', signal)
}

export function generateItemCode(
  catalog: PosCatalogContext,
  categoryId: string,
  signal?: AbortSignal,
): Promise<string> {
  return generateCode(catalog, 'items', categoryId, signal)
}

/** Placeholder only; the next available number comes from the backend. */
export function itemCodeExample(categoryPrefix?: string | null): string {
  const prefix = categoryPrefix?.trim() ?? ''
  return prefix ? `${prefix}${prefix.endsWith('-') ? '' : '-'}001` : '001'
}