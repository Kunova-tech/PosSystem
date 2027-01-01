import { apiRequest } from '@/services/httpClient'

export type CompanyProfile = {
  name: string
  ssmRegistrationNo: string
  oldRegistrationNo: string
  sstRegistrationNo: string
  address: string
  phone: string
  email: string
  logo: string | null
}

export function fetchCompanyProfile(companyId: string, signal: AbortSignal) {
  return apiRequest<CompanyProfile>(`/api/companies/${encodeURIComponent(companyId)}/profile`, { cache: 'no-store', signal })
}

export function saveCompanyProfile(companyId: string, profile: CompanyProfile) {
  return apiRequest<CompanyProfile>(`/api/companies/${encodeURIComponent(companyId)}/profile`, { method: 'PUT', body: profile })
}
