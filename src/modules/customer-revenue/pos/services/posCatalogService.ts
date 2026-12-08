import { apiRequest } from '@/services/httpClient'

export type PosCatalogOwner = {
  type: 'company' | 'group'
  id: string
}

export type PosCatalogContext = PosCatalogOwner & {
  catalogId: number
}

type PosCatalogResponse = {
  id: number
  companyId: number | null
  groupId: number | null
}

function positiveId(value: string): boolean {
  return /^[1-9]\d*$/.test(value)
    && Number.isSafeInteger(Number(value))
}

export function selectedPosOwner(
  companyId: string,
  selectedGroupId: string | null,
): PosCatalogOwner | null {
  if (companyId) {
    return positiveId(companyId)
      ? { type: 'company', id: companyId }
      : null
  }

  // The company picker currently returns group IDs such as "group-1".
  const groupId = selectedGroupId?.replace(/^group-/, '') ?? ''

  return positiveId(groupId)
    ? { type: 'group', id: groupId }
    : null
}

export function posOwnerKey(owner: PosCatalogOwner): string {
  return `${owner.type}:${owner.id}`
}

export function posOwnerPath(owner: PosCatalogOwner): string {
  if (
    !['company', 'group'].includes(owner.type)
    || !positiveId(owner.id)
  ) {
    throw new Error('Select a valid company or group.')
  }

  const resource = owner.type === 'company' ? 'companies' : 'groups'

  return `/api/${resource}/${encodeURIComponent(owner.id)}`
}

export async function fetchPosCatalog(
  owner: PosCatalogOwner,
  signal?: AbortSignal,
): Promise<PosCatalogContext> {
  const result = await apiRequest<PosCatalogResponse>(
    `${posOwnerPath(owner)}/pos-catalog`,
    { cache: 'no-store', signal },
  )

  const matchesOwner = result && (
    owner.type === 'company'
      ? result.companyId === Number(owner.id) && result.groupId === null
      : result.groupId === Number(owner.id) && result.companyId === null
  )

  if (
    !result
    || !Number.isSafeInteger(result.id)
    || result.id <= 0
    || !matchesOwner
  ) {
    throw new Error('Could not verify the selected POS catalog.')
  }

  return {
    type: owner.type,
    id: owner.id,
    catalogId: result.id,
  }
}