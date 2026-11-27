import { DeleteDialog } from '@/components/ui/DeleteDialog'
import { PermissionChoices, permissionCodeByOption, permissionOptionByCode } from '../components/PermissionChoices'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { AccessDialog, AccessMemberRow, AccessResultList } from '../components/AccessDialog'
import { FormField } from '@/components/ui/FormField'
import { IconButton } from '@/components/ui/IconButton'
import { TextField } from '@/components/ui/TextField'
import { SelectField } from '@/components/ui/SelectField'
import { IconCircleCheck, IconPencil, IconPlus, IconSearch, IconTrash, IconX } from '@/components/icons/Icons'
import { useCompanyStore } from '@/stores/companyStore'
import { useAuthStore } from '@/stores/authStore'
import { notifySuccess, notifyError } from '@/stores/toastStore'
import { useCompanyEntityPermissions } from '../hooks/useCompanyEntityPermissions'
import { apiRequest, ApiError } from '@/services/httpClient'
import { accessPermissionGroups, type AccessRole } from '../mock/rolesAndAccess'
import { deleteEntityRoleTemplate, renameEntityRoleTemplate, createEntityRoleTemplate, fetchEntityRoleTemplates, updateEntityRoleTemplateStatus, type EntityRoleTemplate, fetchRoleTemplateSyncCandidates, previewRoleTemplateUpdate, saveRoleTemplateUpdate, type RoleTemplateUpdate, type RoleTemplatePreview, type RoleTemplateSyncCandidate } from '../services/identityService'
import './IdentityPage.css'
import './RolesAndAccessPage.css'
import { TemplateAssignmentDialog } from './TemplateAssignmentDialog'

// Reset this isolated UI demo on account/company changes; selections do not authorize API requests.
export function RolesAndAccessPage() {
  const selectedEntityId = useCompanyStore(state => state.companyId || state.selectedGroupId || '')
  const userId = useAuthStore(state => state.user?.id)
  return <RolesAndAccessEditor key={`${userId}:${selectedEntityId}`} />
}

type RoleEditor = { name: string; permissions: string[] }
type PermissionResponse = {
  id: string
  code: string
  permissionName: string
}

const totalPermissions = accessPermissionGroups.reduce((sum, group) => sum + group.permissions.length, 0)
const differs = (a: string[], b: string[]) => a.length !== b.length || a.some(id => !b.includes(id))

function toAccessRoles(templates: EntityRoleTemplate[], catalog: PermissionResponse[]): AccessRole[] {
  return templates.map(role => ({
    id: role.id,
    name: role.name,
    enabled: role.status === 'enabled',
    createdAt: '',
    peopleCount: role.peopleCount,
    permissions: role.permissionIds.map(
      id => { const code = catalog.find(item => item.id === id)?.code ?? id; return permissionOptionByCode[code] ?? code }
    ),
  }))
}

function RolesAndAccessSkeleton() {
  const { t } = useTranslation()

  return (
    <section
      className="roles-access identity-profile-skeleton"
      role="status"
      aria-label={t('access.loading')}
      aria-busy="true"
    >
      <div className="roles-access__content" aria-hidden="true">
        <div className="roles-access__workspace">
          <div className="roles-access__sidebar">
            <div className="roles-access__skeleton-section">
              <div className="identity-profile-skeleton__heading" />
              <div className="identity-profile-skeleton__button" />
            </div>
            <div className="roles-access__role-list">
              {[0, 1, 2, 3].map(index => (
                <div className="roles-access__skeleton-section" key={index}>
                  <div className="identity-profile-skeleton__heading" />
                  <div className="identity-profile-skeleton__hint" />
                </div>
              ))}
            </div>
          </div>
          <div className="roles-access__panel">
            <div className="roles-access__role-heading">
              <div className="identity-profile-skeleton__heading" />
              <div className="identity-profile-skeleton__hint" />
            </div>
            <div className="roles-access__groups">
              {[0, 1, 2].map(index => (
                <div className="roles-access__group" key={index}>
                  <div className="identity-profile-skeleton__heading" />
                  <div className="roles-access__permissions">
                    {[0, 1, 2].map(item => (
                      <div className="identity-profile-skeleton__company" key={item} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

function RolesAndAccessEditor() {
  const { t } = useTranslation()
  const companyId = useCompanyStore(state => state.companyId || state.selectedGroupId || '')
  const companyReady = useCompanyStore(state => Boolean(
    state.companyId
      ? state.companies.some(company => company.value === state.companyId)
      : state.selectedGroupId && state.groups.some(group => group.id === state.selectedGroupId)
  ))
  const entityAccess = useCompanyEntityPermissions(
    companyReady ? companyId : ''
  )

  const entityId = entityAccess.entityId

  const canReadRoles =
    entityAccess.permissions.includes('roles.read')

  const canCreateRoles =
    canReadRoles &&
    entityAccess.permissions.includes('roles.create')

  const canRenameRoles =
    canReadRoles &&
    entityAccess.permissions.includes('roles.rename')

  const canUpdateRolePermissions =
    canReadRoles &&
    entityAccess.permissions.includes('roles.permissions.update')

  const canUpdateRoleStatus =
    canReadRoles &&
    entityAccess.permissions.includes('roles.status.update')

  const canDeleteRoles =
    canReadRoles &&
    entityAccess.permissions.includes('roles.delete')
  const [isSaving, setIsSaving] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [rolesLoadError, setRolesLoadError] = useState<false | 403 | true>(false)
  const [isRenaming, setIsRenaming] = useState(false)
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false)
  const [permissionCatalog, setPermissionCatalog] =
    useState<PermissionResponse[]>([])
  const [syncOpen, setSyncOpen] = useState(false)
  const [assignOpen, setAssignOpen] = useState(false)
  const canAssign = canReadRoles && entityAccess.permissions.includes('roles.assign') &&
    entityAccess.permissions.includes('identity.employees.read')
  const [isDeleting, setIsDeleting] = useState(false)
  const ids = useId()
  const [roles, setRoles] = useState<AccessRole[]>([])
  const [drafts, setDrafts] = useState<Record<string, string[]>>({})
  const [selectedId, setSelectedId] = useState('')
  const [editor, setEditor] = useState<RoleEditor | null>(null)
  const [nameError, setNameError] = useState('')
  const [inlineName, setInlineName] = useState<string | null>(null)
  const [inlineError, setInlineError] = useState('')
  const [accessSearch, setAccessSearch] = useState('')
  useEffect(() => { setInlineName(null); setInlineError(''); setAccessSearch('') }, [selectedId])
  const [deleteId, setDeleteId] = useState<string | null>(null)

  const selected = roles.find(role => role.id === selectedId)
  const permissions = selected ? drafts[selected.id] : []
  const added = selected ? permissions.filter(id => !selected.permissions.includes(id)).length : 0
  const removed = selected ? selected.permissions.filter(id => !permissions.includes(id)).length : 0
  const changes = added + removed
  const hasDrafts = roles.some(role => differs(drafts[role.id], role.permissions))
  const deleteRole = roles.find(role => role.id === deleteId)
  const editorOpen = editor !== null

  useEffect(() => {
    if (!hasDrafts && !editorOpen) return

    function warnBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = ''
    }

    window.addEventListener('beforeunload', warnBeforeUnload)

    return () => {
      window.removeEventListener('beforeunload', warnBeforeUnload)
    }
  }, [hasDrafts, editorOpen])

  useEffect(() => {
    const controller = new AbortController()

    setRoles([])
    setDrafts({})
    setPermissionCatalog([])
    setSelectedId('')
    setEditor(null)
    setRolesLoadError(false)

    if (!companyReady || !entityId) {
      setIsLoading(true)
      return () => controller.abort()
    }

    async function loadRoles(selectedEntityId: string) {
      setIsLoading(true)

      try {
        const [result, catalog] = await Promise.all([
          fetchEntityRoleTemplates(selectedEntityId, controller.signal),
          apiRequest<PermissionResponse[]>(
            `/api/identity/permissions?entityId=${encodeURIComponent(selectedEntityId)}`,
            {
              auth: true,
              cache: 'no-store',
              signal: controller.signal,
            }
          ),
        ])

        if (controller.signal.aborted) return

        const nextRoles = toAccessRoles(result, catalog)

        setPermissionCatalog(catalog)
        setRoles(nextRoles)
        setDrafts(
          Object.fromEntries(
            nextRoles.map(role => [
              role.id,
              [...role.permissions],
            ])
          )
        )
        setSelectedId(nextRoles[0]?.id ?? '')
      } catch (error) {
        if (controller.signal.aborted) return
        setRolesLoadError(error instanceof ApiError && error.status === 403 ? 403 : true)
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false)
        }
      }
    }

    void loadRoles(entityId)

    return () => controller.abort()
  }, [
    t,
    companyReady,
    entityId,
  ])


  function update(next: string[]) {
    if (!canUpdateRolePermissions || !selected) return
    setDrafts(current => ({ ...current, [selectedId]: next }))
  }

  async function reloadTemplates(scopeId: string, preferredId?: string) {
    try {
      const templates = await fetchEntityRoleTemplates(scopeId)
      const nextRoles = toAccessRoles(templates, permissionCatalog)
      setRoles(nextRoles)
      setDrafts(Object.fromEntries(nextRoles.map(role => [role.id, [...role.permissions]])))
      setSelectedId(current => nextRoles.find(role => role.id === (preferredId ?? current))?.id ?? nextRoles[0]?.id ?? '')
    } catch {
      notifyError(t('access.savedRefreshFailed'))
    }
  }

  async function toggleRole(id: string) {
    if (!entityId || !canUpdateRoleStatus || isUpdatingStatus || isSaving) return

    const role = roles.find(item => item.id === id)
    if (!role) return

    const enabled = !role.enabled
    setIsUpdatingStatus(true)

    try {
      await updateEntityRoleTemplateStatus(entityId, id, enabled ? 'enabled' : 'disabled')

      setRoles(current =>
        current.map(item =>
          item.id === id ? { ...item, enabled } : item
        )
      )

      notifySuccess(t('access.statusSaved'))
      await reloadTemplates(entityId)
    } catch {
      notifyError(t('access.statusFailed'))
    } finally {
      setIsUpdatingStatus(false)
    }
  }

  async function saveInlineName() {
    if (!entityId || !canRenameRoles || inlineName === null || !selected || isRenaming || syncOpen || assignOpen) return
    const name = inlineName.trim()
    if (name === selected.name) return
    if (!name) { setInlineError(t('access.nameRequired')); return }
    if (roles.some(role => role.id !== selected.id && role.name.toLocaleLowerCase() === name.toLocaleLowerCase())) { setInlineError(t('access.nameDuplicate')); return }
    setIsRenaming(true)
    try {
      const result = await renameEntityRoleTemplate(entityId, selected.id, name, selected.name)
      setRoles(current => current.map(role => role.id === selected.id ? { ...role, name: result.name } : role))
      setInlineName(null)
      setInlineError('')
      notifySuccess(t('access.roleRenamed'))

    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setInlineError(t('access.templateRenameConflict'))
      } else {
        notifyError(t('access.renameFailed'))
      }
    } finally {
      setIsRenaming(false)
    }
  }

  function openPermissionSave() {
    if (entityId && selected && canUpdateRolePermissions && changes && !isUpdatingStatus && !isSaving) setSyncOpen(true)
  }

  async function handleDeleteRole() {
    if (!entityId || !canDeleteRoles || !deleteRole || isDeleting || deleteRole.enabled) return
    const roleId = deleteRole.id
    setIsDeleting(true)

    try {
      await deleteEntityRoleTemplate(entityId, roleId)

      const remaining = roles.filter(role => role.id !== roleId)
      setRoles(current => current.filter(role => role.id !== roleId))
      setDrafts(current => {
        const next = { ...current }
        delete next[roleId]
        return next
      })
      setSelectedId(current =>
        current === roleId ? remaining[0]?.id ?? '' : current
      )
      setDeleteId(null)
      notifySuccess(t('access.roleDeleted'))
    } catch (error) {
      notifyError(t(
        error instanceof ApiError && error.status === 409
          ? 'access.deleteConflict'
          : 'access.deleteFailed'
      ))
    } finally {
      setIsDeleting(false)
    }
  }

  function openEditor() {
    if (!canCreateRoles || isLoading || isSaving) return
    setNameError('')
    if (!editor) setEditor({ name: '', permissions: [] })
    setSelectedId('__new__')
  }


  async function saveRole() {
    if (!entityId || !canCreateRoles || !editor || isSaving || isUpdatingStatus) return
    const name = editor.name.trim()
    if (!name) { setNameError(t('access.nameRequired')); return }
    if (roles.some(role => role.name.toLocaleLowerCase() === name.toLocaleLowerCase())) { setNameError(t('access.nameDuplicate')); return }
    const permissionIds: string[] = []

    for (const option of editor.permissions) {
      const code = permissionCodeByOption[option] ?? option
      const permission = permissionCatalog.find(item => item.code === code)

      if (!permission) {
        notifyError(t('access.permissionMappingPending'))
        return
      }

      permissionIds.push(permission.id)
    }
    setIsSaving(true)
    try {
      const { templateId: id } = await createEntityRoleTemplate(entityId, { name, permissionIds })
      const next: AccessRole = { id, name, enabled: true, permissions: [...editor.permissions], peopleCount: 0, createdAt: '' }
      setRoles(items => [...items, next])
      setDrafts(items => ({ ...items, [id]: next.permissions }))
      setSelectedId(id)

      setEditor(null)
      notifySuccess(t('access.roleSaved'))
      await reloadTemplates(entityId, id)
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setNameError(t('access.nameDuplicate'))
      } else if (error instanceof ApiError && error.status === 403) {
        notifyError(t('access.createForbidden'))
      } else {
        notifyError(t('access.createFailed'))
      }
    } finally {
      setIsSaving(false)
    }
  }
  if (
    !companyReady ||
    entityAccess.isLoading ||
    (!entityAccess.error && canReadRoles && isLoading)
  ) {
    return <RolesAndAccessSkeleton />
  }

  if (entityAccess.error || (canReadRoles && rolesLoadError === true)) {
    return (
      <p role="alert">
        {t('access.loadFailed')}
      </p>
    )
  }

  if (!canReadRoles || rolesLoadError === 403) {
    return <p role="status">{t('access.readForbidden')}</p>
  }

  return <section className="roles-access" aria-label={t('access.title')}>
    <div className="roles-access__content">
      <div className="roles-access__workspace">
        <aside className="roles-access__sidebar" aria-label={t('access.roleTemplates')}>
          <div className="roles-access__list-heading"><span>{t('access.roleTemplates')}</span><span>{roles.length}</span></div>{canCreateRoles && <div className="roles-access__add-wrap"><Button variant="ghost" className="roles-access__add-role" aria-pressed={selectedId === '__new__'} onClick={openEditor} disabled={isLoading || isSaving || isUpdatingStatus || syncOpen}><span className="roles-access__add-label"><span className="roles-access__add-title"><IconPlus />{t('access.addRole')}</span></span><span className="roles-access__add-description">{t('access.createNewRole')}</span></Button></div>}
          <div className="roles-access__role-list" tabIndex={0} role="region" aria-label={t('access.roleTemplates')}>
            {roles.map(role => <button type="button" className="roles-access__role" key={role.id} aria-pressed={selectedId === role.id} disabled={syncOpen || isRenaming} onClick={() => { setSelectedId(role.id); setInlineName(null); setInlineError('') }}>
              <strong>{role.name}</strong><span>{t('access.roleMeta', { count: drafts[role.id].length })} · {t(role.enabled ? 'access.enabled' : 'access.disabled')}{differs(drafts[role.id], role.permissions) ? ` · ${t('access.unsaved')}` : ''}</span>
            </button>)}
          </div>
        </aside>
        <div className="roles-access__panel">
          {isLoading ? (
            <p className="roles-access__empty" role="status">
              {t('access.loading')}
            </p>
          ) : editor && selectedId === '__new__' ? <form className="roles-access__create-panel" noValidate onSubmit={event => { event.preventDefault(); saveRole() }}>
            <header className="roles-access__role-heading">
              <div className="roles-access__create-fields"><FormField className="roles-access__name-field" htmlFor={`${ids}-new-name`} label={t('access.templateName')} error={nameError}><TextField id={`${ids}-new-name`} autoFocus required maxLength={80} placeholder={t('access.templateNamePlaceholder')} value={editor.name} hasError={!!nameError} aria-invalid={!!nameError} aria-describedby={nameError ? `${ids}-new-name-error` : undefined} onChange={event => { setEditor({ ...editor, name: event.target.value }); setNameError('') }} /></FormField>
              </div>
              <div className="roles-access__search-row"><div className="roles-access__access-search"><IconSearch aria-hidden="true" /><TextField type="search" aria-label={t('access.searchPermissionCategories')} placeholder={t('access.searchPermissionCategories')} value={accessSearch} onChange={event => setAccessSearch(event.target.value)} /></div><span className="roles-access__selected-total" role="status">{t('access.granted', { count: editor.permissions.length, total: totalPermissions })}</span></div>
            </header>
            <PermissionChoices permissions={editor.permissions} onChange={next => setEditor({ ...editor, permissions: next })} idPrefix={`${ids}-create`} query={accessSearch} catalog={permissionCatalog} />
            <footer className="roles-access__footer"><div className="roles-access__actions"><Button variant="ghost" disabled={isSaving} onClick={() => { setEditor(null); setNameError(''); setSelectedId(roles[0]?.id ?? '') }}>{t('access.cancel')}</Button><Button type="submit" disabled={isSaving}>{t('access.saveRole')}</Button></div></footer>
          </form> : selected ? <>
            <header className="roles-access__role-heading">
              <div className="roles-access__name">
                <div className="roles-access__inline-title">
                  {inlineName !== null ? <form className="roles-access__inline-form" onSubmit={event => { event.preventDefault(); saveInlineName() }}>
                    <TextField disabled={isRenaming} autoFocus aria-label={t('access.templateName')} maxLength={80} value={inlineName} hasError={!!inlineError} aria-invalid={!!inlineError} aria-describedby={inlineError ? `${ids}-inline-error` : undefined} onChange={event => { setInlineName(event.target.value); setInlineError('') }} onKeyDown={event => { if (event.key === 'Escape' && !isRenaming) { setInlineName(null); setInlineError('') } }} />
                    <IconButton
                      type="submit"
                      variant="secondary"
                      label={t('access.rename')}
                      disabled={!canRenameRoles || isRenaming || inlineName.trim() === selected.name}
                    >
                      <IconCircleCheck />
                    </IconButton>

                    <IconButton
                      type="button"
                      variant="ghost"
                      label={t('access.cancel')}
                      disabled={isRenaming}
                      onClick={() => {
                        setInlineName(null)
                        setInlineError('')
                      }}
                    >
                      <IconX />
                    </IconButton>
                  </form> : <><h2>{selected.name}</h2>{canRenameRoles && <IconButton label={t('access.editRole', { name: selected.name })} variant="ghost" onClick={() => { setInlineName(selected.name); setInlineError('') }} disabled={isSaving || isUpdatingStatus || syncOpen || assignOpen}><IconPencil /></IconButton>}</>}
                  {inlineError && <p id={`${ids}-inline-error`} role="alert">{inlineError}</p>}
                </div>
                <div className="roles-access__role-actions">
                  {canAssign && selected.enabled && (
                    <Button variant="secondary" className="roles-access__assign-button"
                      disabled={isSaving || isUpdatingStatus || syncOpen} onClick={() => setAssignOpen(true)}>
                      {t('access.assignTo')}
                    </Button>
                  )}
                  {canDeleteRoles && <IconButton variant="ghost" className="roles-access__delete"
                    tooltipClassName="roles-access__delete-tooltip"
                    label={selected.enabled ? t('access.disableBeforeDelete') : t('access.deleteRole', { name: selected.name })}
                    onClick={() => setDeleteId(selected.id)}
                    disabled={selected.enabled || isDeleting || isUpdatingStatus || isSaving || isRenaming || syncOpen || assignOpen}>
                    <IconTrash />
                  </IconButton>}
                  {canUpdateRoleStatus ? <label className="identity-invite-switch">
                    <input
                      type="checkbox"
                      role="switch"
                      checked={selected.enabled}
                      disabled={isUpdatingStatus || isSaving || syncOpen}
                      aria-label={t('access.statusForRole', { name: selected.name })}
                      onChange={() => void toggleRole(selected.id)}
                    />
                    {t(selected.enabled ? 'access.enabled' : 'access.disabled')}
                  </label> : <span>{t(selected.enabled ? 'access.enabled' : 'access.disabled')}</span>}
                  <span className="roles-access__people-count">{t('access.templatePeople', { count: selected.peopleCount })}</span>
                </div>
              </div>
              <div className="roles-access__search-row"><div className="roles-access__access-search"><IconSearch aria-hidden="true" /><TextField type="search" aria-label={t('access.searchPermissionCategories')} placeholder={t('access.searchPermissionCategories')} value={accessSearch} onChange={event => setAccessSearch(event.target.value)} /></div><span className="roles-access__selected-total" role="status">{t('access.granted', { count: permissions.length, total: totalPermissions })}</span></div>
            </header>
            <PermissionChoices permissions={permissions} onChange={update} idPrefix={`${ids}-selection`} query={accessSearch} disabled={!canUpdateRolePermissions || syncOpen} catalog={permissionCatalog} />
            {canUpdateRolePermissions && <footer className="roles-access__footer">
              <div className="roles-access__feedback" role="status">
                {changes ? t('access.changes', { count: changes }) : t('access.noChanges')}
                <small aria-hidden={!changes}>{t('access.changeDetails', { added, removed })}</small>
              </div>
              <div className="roles-access__actions"><Button variant="ghost" disabled={!changes || syncOpen} onClick={() => update([...selected.permissions])}>{t('access.discard')}</Button><Button disabled={!changes || syncOpen} onClick={openPermissionSave}>{t('access.save')}{changes ? ` · ${changes}` : ''}</Button></div>
            </footer>}
          </> : <p className="roles-access__empty">{t('access.noRoles')}</p>}
        </div>
      </div>
    </div>
    {assignOpen && selected && entityId && (
      <TemplateAssignmentDialog
        entityId={entityId}
        template={selected}
        templates={roles}
        catalog={permissionCatalog}
        onClose={() => setAssignOpen(false)}
        onSaved={() => reloadTemplates(entityId, selected.id)}
      />
    )}
    {syncOpen && selected && entityId && (
      <TemplateSyncDialog
        key={selected.id}
        entityId={entityId}
        template={selected}
        permissionIds={permissions.map(option => permissionCatalog.find(item => item.code === (permissionCodeByOption[option] ?? option))?.id ?? option)}
        catalog={permissionCatalog}
        canSync={selected.enabled && selected.peopleCount > 0 &&
          entityAccess.permissions.includes('roles.assign') && entityAccess.permissions.includes('identity.employees.read')}
        onClose={() => setSyncOpen(false)}
        onSaved={async () => {
          const id = selected.id
          setRoles(current => current.map(role => role.id === id ? { ...role, permissions: [...permissions] } : role))
          await reloadTemplates(entityId, id)
        }}
      />
    )}
    <DeleteDialog
      open={!!deleteRole}
      title={t('access.deleteTitle')}
      description={t('access.templateDeleteConfirm', { name: deleteRole?.name, count: deleteRole?.peopleCount ?? 0 })}
      confirmLabel={t('access.delete')}
      busy={isDeleting}
      confirmDisabled={!canDeleteRoles || !!deleteRole?.enabled}
      onCancel={() => {
        if (!isDeleting) setDeleteId(null)
      }}
      onConfirm={handleDeleteRole}
    />
  </section>
}

function TemplateSyncDialog({
  entityId, template, permissionIds, catalog, canSync, onClose, onSaved,
}: {
  entityId: string
  template: AccessRole
  permissionIds: string[]
  catalog: PermissionResponse[]
  canSync: boolean
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const { t } = useTranslation()
  const [mode, setMode] = useState<RoleTemplateUpdate['mode']>(canSync ? 'SELECTED' : 'TEMPLATE_ONLY')
  const [selected, setSelected] = useState<string[]>([])
  const [candidates, setCandidates] = useState<RoleTemplateSyncCandidate[]>([])
  const [offset, setOffset] = useState(0)
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(canSync)
  const [candidateError, setCandidateError] = useState<'retryable' | 'session' | 'forbidden' | 'missing' | null>(null)
  const [retry, setRetry] = useState(0)
  const blocked = candidateError !== null && candidateError !== 'retryable'
  const [confirmed, setConfirmed] = useState<{ update: RoleTemplateUpdate; preview: RoleTemplatePreview }>()
  const [result, setResult] = useState<Record<string, string>>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!canSync) return
    const controller = new AbortController()
    setLoading(true)
    setCandidateError(null)
    fetchRoleTemplateSyncCandidates(entityId, template.id, offset, controller.signal).then(page => {
      if (controller.signal.aborted) return
      setCandidates(current => [...current.slice(0, offset), ...page])
      setMore(page.length === 50)
    }).catch(failure => {
      if (!controller.signal.aborted) setCandidateError(failure instanceof ApiError
        ? failure.status === 401 ? 'session' : failure.status === 403 ? 'forbidden'
          : failure.status === 404 ? 'missing' : 'retryable'
        : 'retryable')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [canSync, entityId, offset, retry, template.id])

  const name = (id: string) => candidates.find(candidate => candidate.membershipId === id)?.name ?? id
  const permissionName = (id: string) => catalog.find(permission => permission.id === id)?.permissionName ?? id
  const reason = (value: string) => {
    const [code, id] = value.split(':')
    return t('access.syncReason.' + code, { defaultValue: value, permission: id ? permissionName(id) : '' })
  }

  async function confirm() {
    if (busy || blocked) return
    setBusy(true)
    setError('')
    try {
      if (confirmed) {
        const response = await saveRoleTemplateUpdate(entityId, template.id, confirmed.update, confirmed.preview)
        if (!response.templateSaved) {
          setError(t('access.permissionsSaveFailed'))
          return
        }
        setResult(response.members)
        notifySuccess(t('access.syncSavedToast'))
        await onSaved()
      } else {
        const update: RoleTemplateUpdate = {
          permissionIds, mode, membershipIds: mode === 'SELECTED' ? selected : [],
        }
        const preview = await previewRoleTemplateUpdate(entityId, template.id, update)
        setConfirmed({ update, preview })
      }
    } catch (failure) {
      if (failure instanceof ApiError && [401, 403, 404].includes(failure.status ?? 0)) {
        setCandidateError(failure.status === 401 ? 'session' : failure.status === 403 ? 'forbidden' : 'missing')
        setConfirmed(undefined)
      } else if (failure instanceof ApiError && failure.status === 409 && confirmed) {
        setConfirmed(undefined)
        setError(t('access.syncPreviewExpired'))
      } else {
        setError(failure instanceof ApiError && failure.status === 403
          ? t('access.syncForbidden')
          : t(confirmed ? 'access.permissionsSaveFailed' : 'access.syncPreviewFailed'))
      }
    } finally {
      setBusy(false)
    }
  }

  const rows = result
    ? Object.entries(result).map(([id, value]) => ({ id, name: name(id), skipped: value !== 'updated', details: reason(value) }))
    : confirmed && Object.entries(confirmed.preview.members).map(([id, change]) => ({
      id, name: name(id), skipped: Boolean(change.reason),
      details: change.reason ? reason(change.reason) : (
        <span>
          {t('access.syncAdded', { permissions: change.added.map(permissionName).join(', ') || '—' })}<br />
          {t('access.syncRemoved', { permissions: change.removed.map(permissionName).join(', ') || '—' })}
        </span>
      ),
    }))

  return <AccessDialog
    open
    title={t('access.syncTitle', { name: template.name })}
    busy={busy}
    error={blocked ? t('access.syncLoadError.' + candidateError) : error}
    confirmDisabled={blocked || (!confirmed && !result && mode === 'SELECTED' && !selected.length)}
    hideConfirm={Boolean(result)}
    variant={result ? 'success' : 'info'}
    confirmLabel={t(confirmed ? 'access.save' : 'access.syncPreview')}
    cancelLabel={t(result ? 'access.syncClose' : confirmed ? 'access.syncBack' : 'access.cancel')}
    onConfirm={confirm}
    onCancel={() => {
      if (confirmed && !result) { setConfirmed(undefined); setError('') }
      else onClose()
    }}
    description={result || confirmed ? (
      <div className="access-dialog__content">
        <p>{t(result ? 'access.syncSaved' : 'access.syncReview')}</p>
        {rows && rows.length > 0 && (
          <AccessResultList rows={rows} />
        )}
      </div>
    ) : (
      <div className="access-dialog__content">
        <FormField label={t('access.syncScope')} htmlFor="template-sync-scope">
          <SelectField id="template-sync-scope" label={t('access.syncScope')} value={mode} disabled={busy || blocked}
            onChange={value => setMode(value as RoleTemplateUpdate['mode'])}
            options={[{value:'TEMPLATE_ONLY',label:t('access.syncTemplateOnly')}, ...(canSync ? [
              {value:'SELECTED',label:t('access.syncSelected')}, {value:'ALL',label:t('access.syncAll')},
            ] : [])]} />
        </FormField>
        {mode !== 'TEMPLATE_ONLY' && <>
          <p className="access-dialog__note">{t('access.syncOverwriteShort')}</p>
          {candidateError === 'retryable' && <div className="access-dialog__load-error" role="alert">
            <span>{t(offset > 0 ? 'access.syncLoadMoreFailed' : 'access.syncLoadFailed')}</span>
            <Button variant="ghost" disabled={busy || loading} onClick={() => {
              setLoading(true); setCandidateError(null); setRetry(value => value + 1)
            }}>{t('access.syncRetry')}</Button>
          </div>}
          {loading && <p role="status">{t('access.loading')}</p>}
          {mode === 'SELECTED' && <p className="access-dialog__count" role="status">{t('access.syncSelectedCount', { count:selected.length })}</p>}
          {mode === 'SELECTED' && candidates.length > 0 && <div className="access-dialog__members">{candidates.map(candidate => (
              <AccessMemberRow key={candidate.membershipId} name={candidate.name}
                checked={selected.includes(candidate.membershipId)} disabled={busy || blocked}
                onChange={checked => setSelected(current => checked
                  ? [...current, candidate.membershipId] : current.filter(id => id !== candidate.membershipId))}
                details={[candidate.department, candidate.position,
                  candidate.levelRank == null ? t('access.levelUnset') : `L${candidate.levelRank}`].filter(Boolean).join(' · ')} />
          ))}</div>}
          {mode === 'SELECTED' && !loading && !candidateError && !candidates.length && <p>{t('access.syncNoMembers')}</p>}
          {more && !loading && !candidateError && <Button variant="ghost" disabled={busy} onClick={() => {
            setLoading(true)
            setOffset(candidates.length)
          }}>{t('access.syncMore')}</Button>}
        </>}
      </div>
    )}
  />
}
