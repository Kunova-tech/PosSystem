import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { apiRequest } from '@/services/httpClient'
import { SelectField } from '@/components/ui/SelectField'
import { Button } from '@/components/ui/Button'
import { FormField } from '@/components/ui/FormField'
import { fetchInvitationEntityOrganization } from '../services/organizationService'
import { MemberPermissionSelection, type PermissionCatalogItem } from './MemberPermissionSelection'
import { fetchEntityRoleTemplates, type EntityRoleTemplate } from '../services/identityService'
import { useCompanyEntityPermissions } from '../hooks/useCompanyEntityPermissions'
import { EmployeePlacementFields, placementError } from './EmployeePlacementFields'
import '../pages/UserDetailPage.css'
import './InvitationPermissions.css'

export type InvitationPermissionDraft = {
  templateId: string | null
  permissionIds: string[]
  ready: boolean
  placementValid?: boolean
  departmentId?: string
  positionId?: string
}

export function InvitationPermissions({ entityId, draft, disabled, showErrors, onChange }: {
  entityId: string
  draft: InvitationPermissionDraft | undefined
  disabled: boolean
  showErrors?: boolean
  onChange: (draft: InvitationPermissionDraft) => void
}) {
  const { t } = useTranslation()
  const access = useCompanyEntityPermissions(entityId)
  const canConfigure = access.permissions.includes('roles.read') && access.permissions.includes('roles.assign')
  const [data, setData] = useState<{ templates: EntityRoleTemplate[]; catalog: PermissionCatalogItem[] }>()
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [ready, setReady] = useState(false)
  const [organization, setOrganization] = useState<Awaited<ReturnType<typeof fetchInvitationEntityOrganization>>>()
  const [organizationFailed, setOrganizationFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    setOrganization(undefined)
    setOrganizationFailed(false)
    fetchInvitationEntityOrganization(entityId, controller.signal).then(result => {
      if (!controller.signal.aborted) setOrganization(result)
    }).catch(() => {
      if (!controller.signal.aborted) setOrganizationFailed(true)
    })
    return () => controller.abort()
  }, [entityId, retry])

  useEffect(() => {
    if (access.isLoading) return
    if (!canConfigure || access.error) return
    const controller = new AbortController()
    setReady(false)
    setFailed(false)
    Promise.all([
      fetchEntityRoleTemplates(entityId, controller.signal),
      apiRequest<PermissionCatalogItem[]>(`/api/identity/permissions?entityId=${encodeURIComponent(entityId)}`, {
        auth: true, cache: 'no-store', signal: controller.signal,
      }),
    ]).then(([templates, catalog]) => {
      if (!controller.signal.aborted) {
        setData({ templates, catalog })
        setReady(true)
      }
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    })
    return () => controller.abort()
  }, [entityId, canConfigure, access.isLoading, access.error, retry])

  // Report readiness separately from loading so submitting cannot lose a configured scope.
  useEffect(() => {
    const loaded = Boolean(organization) && !access.isLoading && !access.error && (!canConfigure || ready)
    const placementValid = Boolean(organization) && !placementError(organization, draft ?? {})
    if (draft?.ready !== loaded || draft?.placementValid !== placementValid) {
      onChange({ ...draft, templateId: draft?.templateId ?? null, permissionIds: draft?.permissionIds ?? [], ready: loaded, placementValid })
    }
  }, [access.isLoading, access.error, canConfigure, ready, organization, draft, onChange])

  if (access.isLoading) return <p role="status">{t('access.loading')}</p>
  if (access.error || failed || organizationFailed) return <p role="alert">{t('users.memberPermissionsLoadFailed')} <Button
    variant="ghost" disabled={disabled} onClick={() => {
      access.refresh()
      setRetry(current => current + 1)
    }}>{t('access.assignmentRetry')}</Button></p>

  const value = draft ?? { templateId: null, permissionIds: [], ready: false }
  return <div className="invitation-permissions__content" data-placement-only={!canConfigure}>
    <div className="invitation-permissions__settings">
      <EmployeePlacementFields id={`invite-placement-${entityId}`} catalog={organization} value={value}
        disabled={disabled} showErrors={showErrors} onChange={placement => onChange({ ...value, ...placement,
          placementValid: !placementError(organization, placement) })} />
    {canConfigure && ready && data && <>
      {value.templateId && <p className="invitation-permissions__template-name">{t('users.memberTemplate', {
        name: data.templates.find(template => template.id === value.templateId)?.name ?? t('access.assignmentNoTemplate'),
      })}</p>}
      <div className="user-access-roles__template">
        <FormField label={t('users.invitationRoleTemplate')} htmlFor={`invite-template-${entityId}`}>
        <SelectField id={`invite-template-${entityId}`} label={t('users.invitationRoleTemplate')}
          value={value.templateId ?? ''} onChange={templateId => {
            if (!templateId) {
              onChange({ ...value, templateId: null, permissionIds: [] })
              return
            }
            const template = data.templates.find(item => item.id === templateId)
            if (template) onChange({ ...value, templateId: template.id, permissionIds: [...template.permissionIds] })
          }} disabled={disabled}
          options={[{ value: '', label: t('users.memberTemplatePlaceholder') },
            ...data.templates.filter(template => template.status === 'enabled').map(template => ({ value: template.id, label: template.name }))]} />
        </FormField>
        <Button variant="ghost" className="invitation-permissions__reset"
          disabled={disabled || (!value.templateId && !value.permissionIds.length)}
          onClick={() => onChange({ ...value, templateId: null, permissionIds: [] })}>
          {t('users.invitationPermissionReset')}
        </Button>
      </div>
    </>}
    </div>
    {canConfigure && <div className="invitation-permissions__list">
      {!organization || !ready || !data ? <p role="status">{t('access.loading')}</p>
        : data && <MemberPermissionSelection catalog={data.catalog} selectedIds={value.permissionIds} disabled={disabled}
        onChange={permissionIds => onChange({ ...value, permissionIds })} />
      }
    </div>}
  </div>
}
