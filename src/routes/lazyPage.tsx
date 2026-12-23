import { lazy, Suspense, type ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'

function PageLoadFailed() {
  const { t } = useTranslation()
  return <div role="alert">
    <p>{t('common.pageLoadFailed')}</p>
    <Button variant="secondary" onClick={() => window.location.reload()}>{t('common.reloadPage')}</Button>
  </div>
}

export function lazyPage<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  const Page = lazy(async () => {
    try {
      return { default: await load() }
    } catch {
      // A deployment may have replaced the requested chunk. Reload only on user action.
      return { default: PageLoadFailed }
    }
  })

  return function LazyPage(props: Props) {
    const { t } = useTranslation()
    return <Suspense fallback={<p role="status">{t('common.loading')}</p>}>
      <Page {...props} />
    </Suspense>
  }
}
