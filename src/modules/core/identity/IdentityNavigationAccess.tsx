import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuthStore } from '@/stores/authStore'
import { useCompanyStore } from '@/stores/companyStore'
import { apiRequest } from '@/services/httpClient'

const routes = [
  ['/system/core/employees', 'identity.employees.read'],
  ['/system/core/organization', 'organization.read'],
  ['/system/core/roles-and-access', 'roles.read'],
  ['/system/core/activity', 'audit.read'],
] as const

const AccessContext = createContext({
  canOpen: (_path: string): boolean => true,
  fallback: null as string | null,
  loading: false,
  failed: false,
  retry: () => {},
})

export const useIdentityNavigationAccess = () => useContext(AccessContext)

export function IdentityNavigationAccessProvider({ children }: { children: ReactNode }) {
  const token = useAuthStore(state => state.accessToken)
  const isOwner = useAuthStore(state => state.user?.isOwner === true)
  const backend = Boolean(token?.startsWith('backend_'))
  const companyId = useCompanyStore(state => state.companyId)
  const groupId = useCompanyStore(state => state.selectedGroupId)
  const catalogReady = useCompanyStore(state => state.catalogReady)
  const entityId = companyId || groupId
  const scope = JSON.stringify([token, entityId])
  const { pathname } = useLocation()
  const [snapshot, setSnapshot] = useState<{ scope: string; permissions: Record<string, string[]> | null }>()
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    if (!backend || !catalogReady) return
    const controller = new AbortController()
    let generation = 0
    async function refresh() {
      const requestId = ++generation
      try {
        const permissions = await apiRequest<Record<string, string[]>>('/api/identity/entities/permissions/effective', {
          auth: true, cache: 'no-store', signal: controller.signal,
        })
        if (!controller.signal.aborted && requestId === generation) setSnapshot({ scope, permissions })
      } catch {
        if (!controller.signal.aborted && requestId === generation) setSnapshot({ scope, permissions: null })
      }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    return () => { controller.abort(); window.removeEventListener('focus', refresh) }
  }, [backend, catalogReady, scope, pathname, revision])

  const permissions = catalogReady && snapshot?.scope === scope ? snapshot.permissions : undefined
  const canOpen = (path: string) => {
    const route = routes.find(([base]) => path === base || path.startsWith(base + '/'))
    if (!route) return true
    if (!backend) return true
    if (entityId) return permissions?.[entityId]?.includes(route[1]) ?? false
    return route[1] === 'audit.read' && Boolean(permissions &&
      (isOwner || Object.values(permissions).some(codes => codes.includes('audit.read'))))
  }
  const fallback = routes.find(([path]) => canOpen(path))?.[0] ?? null
  const retry = () => {
    setSnapshot(undefined)
    setRevision(value => value + 1)
  }
  return <AccessContext.Provider value={{
    canOpen, fallback, loading: backend && permissions === undefined,
    failed: backend && permissions === null, retry,
  }}>
    {children}
  </AccessContext.Provider>
}
