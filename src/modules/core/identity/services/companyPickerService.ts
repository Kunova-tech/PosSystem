import { apiRequest } from '@/services/httpClient'
import type { CompanyGroupRecord } from '@/mocks/data/identity'

type PickerData = {
  companies: { value: string; label: string }[]
  groups: CompanyGroupRecord[]
}

type PickerResponse = {
  companies: {
    id: string
    name: string
    code: string
  }[]
  groups: CompanyGroupRecord[]
}

export async function fetchCompanyPickerData(
  signal?: AbortSignal,
  _backendSession = false,
): Promise<PickerData> {
  const result = await apiRequest<PickerResponse>(
    '/api/companies/picker',
    {
      cache: 'no-store',
      signal,
    },
  )

  if (
    !result ||
    !Array.isArray(result.companies) ||
    !Array.isArray(result.groups)
  ) {
    throw new Error('Invalid company list.')
  }

  const companyIds = new Set<string>()

  const companies = result.companies.map(company => {
    if (
      !company ||
      typeof company.id !== 'string' ||
      !/^[1-9]\d*$/.test(company.id) ||
      typeof company.name !== 'string' ||
      !company.name.trim() ||
      companyIds.has(company.id)
    ) {
      throw new Error('Invalid company list.')
    }

    companyIds.add(company.id)

    return {
      value: company.id,
      label: company.name,
    }
  })

  const groupIds = new Set<string>()

  const groups = result.groups.map(group => {
    if (
      !group ||
      typeof group.id !== 'string' ||
      !/^group-[1-9]\d*$/.test(group.id) ||
      groupIds.has(group.id) ||
      typeof group.name !== 'string' ||
      !group.name.trim() ||
      !Array.isArray(group.companyIds) ||
      group.companyIds.some(
        id => typeof id !== 'string' || !companyIds.has(id),
      ) ||
      new Set(group.companyIds).size !== group.companyIds.length
    ) {
      throw new Error('Invalid company group list.')
    }

    groupIds.add(group.id)

    return {
      id: group.id,
      name: group.name,
      companyIds: group.companyIds,
    }
  })

  return { companies, groups }
}