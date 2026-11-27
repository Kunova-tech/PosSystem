import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useIdentityNavigationAccess } from './IdentityNavigationAccess'
import { useAuthStore } from '@/stores/authStore'
import { useCompanyStore } from '@/stores/companyStore'
import { Button } from '@/components/ui/Button'

export function IdentityAccessRoute() {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const { canOpen, fallback, loading, failed, retry } = useIdentityNavigationAccess()
  const userId = useAuthStore(state => state.user?.id)
  const companyId = useCompanyStore(state => state.companyId)
  if (loading) return null
  if (failed) return <div className="auth-loading" role="alert">
    <p>{t('access.corePermissionsFailed')}</p>
    <Button variant="secondary" onClick={retry}>{t('org.retry')}</Button>
  </div>
  const ownCompanyProfile = Boolean(companyId && userId && pathname === '/system/core/employees/' + userId)
  if (canOpen(pathname) || ownCompanyProfile) return <Outlet />
  if (fallback) return <Navigate to={fallback} replace />
  return <p className="auth-loading" role="status">{t('access.coreNoAccessiblePages')}</p>
}
