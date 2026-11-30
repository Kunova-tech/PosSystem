import { useAuthStore } from '@/stores/authStore'
import { useCompanyStore } from '@/stores/companyStore'
import { identityCompanies, identityCompanyGroups } from './data/identity'

export function startPreviewSession() {
  const company = useCompanyStore.getState()
  company.setData(identityCompanies.map(item => ({ value: item.id, label: item.name })), identityCompanyGroups)
  if (!useCompanyStore.getState().companyId) company.setCompany('company-retail')
  // Seed preview company data without authenticating the visitor.
  // ProtectedRoute sends guests to /login until they explicitly sign in.
  useAuthStore.getState().setHydrated(true)
}
