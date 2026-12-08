import { useEffect, useMemo, useState } from 'react'
import { useCompanyStore } from '@/stores/companyStore'
import {
  fetchPosCatalog,
  posOwnerKey,
  selectedPosOwner,
  type PosCatalogContext,
} from '../services/posCatalogService'

type CatalogLoadState = {
  requestKey: string
  catalog: PosCatalogContext | null
  error: boolean
}

export function usePosCatalog() {
  const companyId = useCompanyStore(state => state.companyId)
  const selectedGroupId = useCompanyStore(state => state.selectedGroupId)
  const catalogReady = useCompanyStore(state => state.catalogReady)

  const [reload, setReload] = useState(0)
  const [result, setResult] = useState<CatalogLoadState | null>(null)

  const owner = useMemo(
    () => catalogReady
      ? selectedPosOwner(companyId, selectedGroupId)
      : null,
    [catalogReady, companyId, selectedGroupId],
  )

  const requestKey = owner
    ? `${posOwnerKey(owner)}:${reload}`
    : ''

  useEffect(() => {
    if (!owner) {
      setResult(null)
      return
    }

    const controller = new AbortController()

    void fetchPosCatalog(owner, controller.signal)
      .then(catalog => {
        if (!controller.signal.aborted) {
          setResult({
            requestKey,
            catalog,
            error: false,
          })
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setResult({
            requestKey,
            catalog: null,
            error: true,
          })
        }
      })

    return () => controller.abort()
  }, [owner, requestKey])

  // Never expose a previous owner's catalog while the new one loads.
  const current = result?.requestKey === requestKey ? result : null

  return {
    owner,
    catalog: current?.catalog ?? null,
    loading: !catalogReady || Boolean(owner && !current),
    error: current?.error ?? false,
    retry: () => setReload(value => value + 1),
  }
}