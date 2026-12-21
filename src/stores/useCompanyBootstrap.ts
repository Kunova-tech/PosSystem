import { useEffect } from 'react'
import { useAuthStore } from './authStore'
import { useCompanyStore } from './companyStore'
import { fetchCompanyPickerData } from '@/modules/core/identity/services/companyPickerService'

// Standalone pages also need the company selection restored on a direct reload.
export function useCompanyBootstrap() {
  const isHydrated = useAuthStore(state => state.isHydrated)
  const userId = useAuthStore(state => state.user?.id)
  const token = useAuthStore(state => state.accessToken)
  const setData = useCompanyStore(state => state.setData)

  useEffect(() => {
    if (!isHydrated) return
    setData([], [], false)
    if (!userId || !token) return
    const controller = new AbortController()
    void fetchCompanyPickerData(controller.signal, token.startsWith('backend_'))
      .then(({ companies, groups }) => {
        if (!controller.signal.aborted) setData(companies, groups)
      })
      .catch(() => {
        if (!controller.signal.aborted) setData([], [])
      })
    return () => controller.abort()
  }, [isHydrated, userId, token, setData])
}
