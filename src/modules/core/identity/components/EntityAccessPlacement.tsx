import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { fetchEmployeePlacementOrganization, type PlacementCatalog } from '../services/organizationService'
import { EmployeePlacementFields, placementError, type PlacementDraft } from './EmployeePlacementFields'
import './InvitationPermissions.css'

export type AccessPlacementDraft = PlacementDraft & { ready: boolean; valid: boolean }

export function EntityAccessPlacement({ entityId, name, value, disabled, showErrors, onChange }: {
  entityId: string; name: string; value: AccessPlacementDraft | undefined; disabled: boolean
  showErrors: boolean; onChange: (value: AccessPlacementDraft) => void
}) {
  const { t } = useTranslation()
  const [catalog, setCatalog] = useState<PlacementCatalog>()
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setCatalog(undefined)
    setFailed(false)
    fetchEmployeePlacementOrganization(entityId, controller.signal).then(result => {
      if (!controller.signal.aborted) setCatalog(result)
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [entityId, retry])
  const draft = value ?? { ready: false, valid: false }
  const ready = Boolean(catalog)
  const valid = ready && !placementError(catalog, draft)
  useEffect(() => {
    if (value?.ready !== ready || value?.valid !== valid) onChange({ ...draft, ready, valid })
  }, [value, draft, ready, valid, onChange])
  return <section className="identity-panel invitation-permissions">
    <h3>{name}</h3>
    <div className="employee-access-placement">
      <EmployeePlacementFields id={`access-placement-${entityId}`} catalog={catalog} value={draft}
        disabled={disabled} showErrors={showErrors} onChange={next => onChange({ ...next, ready, valid: !placementError(catalog, next) })} />
    </div>
    {failed ? <p role="alert">{t('users.placementLoadFailed')} <Button variant="ghost" disabled={disabled}
      onClick={() => setRetry(current => current + 1)}>{t('access.assignmentRetry')}</Button></p>
      : !catalog && <p role="status">{t('access.loading')}</p>}
  </section>
}
