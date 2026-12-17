import { Button } from '@/components/ui/Button'
import { useTranslation } from 'react-i18next'

export function PosDirectoryState({ message, error = false, onRetry }: { message: string; error?: boolean; onRetry?: () => void }) {
  const { t } = useTranslation()
  return <div className="pos-categories__empty">
    <p role={error ? 'alert' : 'status'}>{message}</p>
    {onRetry && <Button variant="secondary" onClick={onRetry}>{t('pos.retry')}</Button>}
  </div>
}
