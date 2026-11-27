import { useTranslation } from 'react-i18next'
import { FormField } from '@/components/ui/FormField'
import { SelectField } from '@/components/ui/SelectField'
import type { PlacementCatalog } from '../services/organizationService'

export type PlacementDraft = { departmentId?: string; positionId?: string }

export function placementError(catalog: PlacementCatalog | undefined, value: PlacementDraft) {
  if (!value.positionId) return 'org.positionRequired'
  if (!catalog) return 'users.placementLoadFailed'
  const positions = value.departmentId
    ? catalog.departments.find(item => item.id === value.departmentId)?.positions ?? []
    : catalog.companyPositions
  const position = positions.find(item => item.id === value.positionId)
  if (!position || position.levelRank == null) return 'org.invalidPlacement'
  const rank = position.levelRank
  return value.departmentId ? rank >= 3 && rank <= 6 ? null : 'org.invalidPlacement'
    : rank >= 0 && rank <= 2 ? null : 'org.departmentRequired'
}

export function EmployeePlacementFields({ id, catalog, value, disabled, showErrors, onChange }: {
  id: string
  catalog: PlacementCatalog | undefined
  value: PlacementDraft
  disabled: boolean
  showErrors?: boolean
  onChange: (value: PlacementDraft) => void
}) {
  const { t } = useTranslation()
  const positions = value.departmentId
    ? catalog?.departments.find(item => item.id === value.departmentId)?.positions ?? []
    : catalog?.companyPositions ?? []
  const error = showErrors ? placementError(catalog, value) : null
  return <>
    <FormField label={t('users.placementDepartment')} htmlFor={`${id}-department`}>
      <SelectField id={`${id}-department`} label={t('users.placementDepartment')}
        value={value.departmentId ?? ''} disabled={disabled || !catalog}
        options={[{ value: '', label: t('users.executivePlacement') },
          ...(catalog?.departments.map(item => ({ value: item.id, label: item.name })) ?? [])]}
        onChange={departmentId => onChange({ departmentId, positionId: '' })} />
    </FormField>
    <FormField label={`${t('users.colPosition')} *`} htmlFor={`${id}-position`}
      error={error ? t(error) : undefined}
      hint={catalog && !positions.length ? t('users.noEligiblePositions') : undefined}>
      <SelectField id={`${id}-position`} label={`${t('users.colPosition')} *`}
        aria-required aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-position-error` : undefined}
        value={value.positionId ?? ''} disabled={disabled || !catalog || !positions.length}
        options={[{ value: '', label: t('users.selectPosition'), disabled: true },
          ...positions.map(item => ({ value: item.id, label: `${item.name} · L${item.levelRank}` }))]}
        onChange={positionId => onChange({ ...value, positionId })} />
    </FormField>
  </>
}
