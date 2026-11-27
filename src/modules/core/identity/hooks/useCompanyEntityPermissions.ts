import { useCallback, useEffect, useState } from 'react'
import { apiRequest } from '@/services/httpClient'
import { useAuthStore } from '@/stores/authStore'
import { resolveRoleCompanyId } from '../services/identityService'

type EffectivePermissions = {
  entityId: string
  permissions: string[]
}

type PermissionState = {
  companyId: string
  userId: string
  accessToken: string
  entityId: string | null
  permissions: string[]
  error: boolean
  isLoading: boolean
}

export function useCompanyEntityPermissions(companyId: string) {
  const userId = useAuthStore(state => state.user?.id)
  const accessToken = useAuthStore(state => state.accessToken)

  const [state, setState] = useState<PermissionState | null>(null)
  const [revision, setRevision] = useState(0)

  const refresh = useCallback(() => {
    setRevision(value => value + 1)
  }, [])

  const enabled = Boolean(
    companyId &&
    userId &&
    accessToken?.startsWith('backend_')
  )

  const current =
    state?.companyId === companyId &&
    state.userId === userId &&
    state.accessToken === accessToken
      ? state
      : null

  useEffect(() => {
    const controller = new AbortController()

    if (
      !companyId ||
      !userId ||
      !accessToken?.startsWith('backend_')
    ) {
      setState(null)
      return () => controller.abort()
    }

    const requestedCompanyId = companyId
    const requestedUserId = userId
    const requestedToken = accessToken

    setState(previous => {
      const sameContext =
        previous?.companyId === requestedCompanyId &&
        previous.userId === requestedUserId &&
        previous.accessToken === requestedToken

      return sameContext
        ? {
            ...previous,
            permissions: [],
            error: false,
            isLoading: true,
          }
        : null
    })

    async function load() {
      try {
        const entityId = await resolveRoleCompanyId(
          requestedCompanyId,
          controller.signal
        )

        if (controller.signal.aborted) return

        setState({
          companyId: requestedCompanyId,
          userId: requestedUserId,
          accessToken: requestedToken,
          entityId,
          permissions: [],
          error: false,
          isLoading: true,
        })

        const result = await apiRequest<EffectivePermissions>(
          `/api/identity/entities/${encodeURIComponent(entityId)}/permissions/effective`,
          {
            auth: true,
            cache: 'no-store',
            signal: controller.signal,
          }
        )

        if (controller.signal.aborted) return

        if (result.entityId !== entityId) {
          throw new Error('Unexpected permission scope')
        }

        setState({
          companyId: requestedCompanyId,
          userId: requestedUserId,
          accessToken: requestedToken,
          entityId,
          permissions: result.permissions,
          error: false,
          isLoading: false,
        })
      } catch {
        if (controller.signal.aborted) return

        setState({
          companyId: requestedCompanyId,
          userId: requestedUserId,
          accessToken: requestedToken,
          entityId: null,
          permissions: [],
          error: true,
          isLoading: false,
        })
      }
    }

    void load()

    return () => controller.abort()
  }, [companyId, userId, accessToken, revision])

  return {
    entityId: current?.entityId ?? null,
    permissions: current?.permissions ?? [],
    isLoading: enabled && (current === null || current.isLoading),
    error: enabled && Boolean(current?.error),
    refresh,
  }
}