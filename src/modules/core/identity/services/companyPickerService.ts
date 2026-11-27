import { apiRequest } from '@/services/httpClient'
import { fetchAccessibleCompanies } from './identityService'
import type { CompanyGroupRecord } from '@/mocks/data/identity'

type PickerData = {
  companies: { value: string; label: string }[]
  groups: CompanyGroupRecord[]
}

export async function fetchCompanyPickerData(signal?: AbortSignal, backendSession = false): Promise<PickerData> {
  const main =
    import.meta.env.VITE_AI_BACKEND_MODE?.trim() === 'main'

  if (main || backendSession) {
    const result = await apiRequest<{
      companies: {
        id: string
        name: string
        code: string
      }[]
      groups: { id: string; name: string; companyIds: string[] }[]
    }>('/api/identity/accessible-entities', {
      auth: true,
      skipRefresh: true,
      cache: 'no-store',
      signal,
    })

    if (!result || !Array.isArray(result.companies) || !Array.isArray(result.groups)) {
      throw new Error('Invalid company list.')
    }

    const seen = new Set<string>()
    const companies = result.companies.map(item => {
      if (
        !item ||
        typeof item.id !== 'string' ||
        !/^[A-Za-z0-9_-]{1,64}$/.test(item.id) ||
        typeof item.name !== 'string' ||
        !item.name.trim() ||
        seen.has(item.id)
      ) {
        throw new Error('Invalid company list.')
      }

      seen.add(item.id)

      return {
        value: item.id,
        label: item.name,
      }
    })

    const groupIds = new Set<string>()
    const groups = result.groups.map(group => {
      if (!group || typeof group.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(group.id)
        || groupIds.has(group.id) || seen.has(group.id) || typeof group.name !== 'string' || !group.name.trim()
        || !Array.isArray(group.companyIds) || group.companyIds.some(id => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id))
        || new Set(group.companyIds).size !== group.companyIds.length) {
        throw new Error('Invalid company group list.')
      }
      groupIds.add(group.id)
      // Group membership can never expand the Session's accessible company list.
      return { id: group.id, name: group.name, companyIds: group.companyIds.filter(id => seen.has(id)) }
    })
    return { companies, groups }
  }

  const { identityCompanyGroups } =
    await import('@/mocks/data/identity')

  const result = await fetchAccessibleCompanies()
  const items = Array.isArray(result.items) ? result.items : []

  return {
    companies: items
      .filter(item => item.status === 'active')
      .map(item => ({
        value: item.id,
        label: item.name,
      })),
    groups: identityCompanyGroups,
  }
}
