import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { fetchPosCatalog, type PosCatalogContext } from '../services/posCatalogService'

export function CentralCatalogGate({ children }: { children: (catalog: PosCatalogContext) => ReactNode }) {
  const { t } = useTranslation()
  const [catalog, setCatalog] = useState<PosCatalogContext | null>(null)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    void fetchPosCatalog({ type: 'central', id: '1' }, controller.signal)
      .then(result => { if (!controller.signal.aborted) setCatalog(result) })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [reload])
  if (failed) return <main className="pos-items"><div className="pos-items__empty">
    <p role="alert">{t('pos.couldNotLoadPosCatalog')}</p>
    <Button onClick={() => { setFailed(false); setReload(value => value + 1) }}>{t('pos.retry')}</Button>
  </div></main>
  return catalog ? children(catalog) :
    <main className="pos-items"><div className="pos-items__empty" role="status">{t('pos.loadingPosCatalog')}</div></main>
}

