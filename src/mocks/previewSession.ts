import { useAuthStore } from '@/stores/authStore'
import { useCompanyStore } from '@/stores/companyStore'
import { identityCompanies, identityCompanyGroups } from './data/identity'
import { seedUsers, toPublicUser } from './data/users'

export function startPreviewSession() {
  const company = useCompanyStore.getState()
  company.setData(identityCompanies.map(item => ({ value: item.id, label: item.name })), identityCompanyGroups)
  if (!useCompanyStore.getState().companyId) company.setCompany('company-retail')
  // Keep /login available for previewing the original authentication screens.
  if (window.location.pathname !== '/login') {
    useAuthStore.getState().setSession(`access_${seedUsers[0].id}`, { ...toPublicUser(seedUsers[0]), isOwner: true, canManageUsers: true })
  }
  useAuthStore.getState().setHydrated(true)
}
