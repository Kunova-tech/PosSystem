import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import type { EmployeeEntityAccessItem } from '../services/identityService'

type Props = {
  id?: string
  className?: string
  error?: string
  items: EmployeeEntityAccessItem[]
  selectedIds: string[]
  disabled: boolean
  onToggle: (id: string) => void
}

export function EmployeeEntityAccessSelection({ id, className = '', error, items, selectedIds, disabled, onToggle }: Props) {
  const { t } = useTranslation()
  return (
    <section id={id} tabIndex={id ? -1 : undefined}
      aria-describedby={error && id ? `${id}-error` : undefined}
      className={`identity-panel user-access-entities ${className}`}>
      <h3>{t('users.entityAccessTitle')}</h3>
      {(['group', 'company'] as const).map(type => {
        const options = items.filter(item => item.entityType === type)
        if (!options.length) return null
        return (
          <div key={type}>
            <h4>{t(type === 'group' ? 'users.entityAccessGroups' : 'users.entityAccessCompanies')}</h4>
            <div className="identity-company-buttons">
              {options.map(item => (
                <Button key={item.entityId}
                  variant={selectedIds.includes(item.entityId) ? 'primary' : 'secondary'}
                  aria-pressed={selectedIds.includes(item.entityId)}
                  disabled={disabled || !item.canUpdate}
                  onClick={() => onToggle(item.entityId)}>
                  {item.name}
                  {item.selected && item.employeeStatus === 'disabled'
                    ? ` · ${t('users.statusInactive')}` : ''}
                </Button>
              ))}
            </div>
          </div>
        )
      })}
      {!items.length && <p className="identity-directory-muted">{t('users.entityAccessEmpty')}</p>}
      {error && <p id={id ? `${id}-error` : undefined} className="identity-field-error" role="alert">{error}</p>}
    </section>
  )
}
