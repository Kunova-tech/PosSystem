import { apiRequest } from '@/services/httpClient'

function positiveId(value: string): boolean {
  return /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value))
}

async function generateCode(companyId: string, kind: 'categories' | 'items', categoryId: string, signal?: AbortSignal): Promise<string> {
  if (!positiveId(companyId) || (categoryId && !positiveId(categoryId))) throw new Error('Invalid code generation request.')
  const result = await apiRequest<{ code: string }>(`/api/companies/${companyId}/${kind}/generate-code`, {
    method: 'POST', signal,
    body: kind === 'items' ? { categoryId: categoryId ? Number(categoryId) : null } : undefined,
  })
  if (!result || typeof result.code !== 'string' || !result.code.trim() || result.code.length > 50) {
    throw new Error('Invalid generated code.')
  }
  return result.code
}

export function generateCategoryCode(companyId: string, signal?: AbortSignal): Promise<string> {
  return generateCode(companyId, 'categories', '', signal)
}

export function generateItemCode(companyId: string, categoryId: string, signal?: AbortSignal): Promise<string> {
  return generateCode(companyId, 'items', categoryId, signal)
}

/** Placeholder only; the next available number always comes from the backend. */
export function itemCodeExample(categoryPrefix?: string | null): string {
  const prefix = categoryPrefix?.trim() ?? ''
  return prefix ? `${prefix}${prefix.endsWith('-') ? '' : '-'}001` : '001'
}
