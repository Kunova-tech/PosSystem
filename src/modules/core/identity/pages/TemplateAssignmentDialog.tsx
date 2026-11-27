import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { AccessDialog, AccessMemberRow, AccessResultList } from '../components/AccessDialog'
import { TextField } from '@/components/ui/TextField'
import { IconSearch } from '@/components/icons/Icons'
import { ApiError } from '@/services/httpClient'
import { notifySuccess } from '@/stores/toastStore'
import {
  fetchAssignmentCandidates, previewTemplateAssignments, saveTemplateAssignments,
  type RoleTemplateAssignmentCandidate, type RoleTemplateAssignmentPreview,
} from '../services/identityService'

const pageSize = 50
const batchLimit = 200

export function TemplateAssignmentDialog({ entityId, template, templates, catalog, fixedMember, onClose, onSaved }: {
  entityId: string
  template: { id: string; name: string }
  templates: { id: string; name: string }[]
  catalog: { id: string; permissionName: string }[]
  fixedMember?: { id: string; name: string }
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const { t } = useTranslation()
  const [query, setQuery] = useState({ search: '', offset: 0 })
  const [page, setPage] = useState<{ query: typeof query; items: RoleTemplateAssignmentCandidate[] }>()
  const [loadError, setLoadError] = useState<typeof query>()
  const [selected, setSelected] = useState<Record<string, string>>(fixedMember ? { [fixedMember.id]: fixedMember.name } : {})
  const [preview, setPreview] = useState<RoleTemplateAssignmentPreview>()
  const [result, setResult] = useState<Record<string, string>>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (fixedMember) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const items = await fetchAssignmentCandidates(entityId, template.id, query.search.trim(), query.offset, controller.signal)
        if (!controller.signal.aborted) setPage({ query, items })
      } catch {
        if (!controller.signal.aborted) setLoadError(query)
      }
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [entityId, template.id, query, fixedMember])

  const candidates = page?.query === query ? page.items : undefined
  const selection = Object.keys(selected)
  const permissionName = (id: string) => catalog.find(item => item.id === id)?.permissionName ?? id
  const templateName = (id: string | null) =>
    id ? templates.find(item => item.id === id)?.name ?? id : t('access.assignmentNoTemplate')
  const describe = (value: string) => {
    const [code, permissionId] = value.split(':')
    return t('access.syncReason.' + code, {
      defaultValue: value, permission: permissionId ? permissionName(permissionId) : '',
    })
  }

  async function confirm() {
    setBusy(true)
    setError('')
    try {
      if (preview) {
        const saved = await saveTemplateAssignments(entityId, template.id, preview)
        setResult(saved)
        if (Object.values(saved).includes('assigned')) notifySuccess(t('access.assignmentSaved'))
        await onSaved()
      } else {
        setPreview(await previewTemplateAssignments(entityId, template.id, selection))
      }
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409 && preview) {
        setPreview(undefined)
        setError(t('access.syncPreviewExpired'))
      } else {
        setError(t(preview ? 'access.assignmentSaveFailed' : 'access.syncPreviewFailed'))
      }
    } finally {
      setBusy(false)
    }
  }

  return <AccessDialog
    open
    title={t('access.assignmentTitle', { name: template.name })}
    variant={result && Object.values(result).includes('assigned') ? 'success' : 'info'}
    busy={busy}
    error={error}
    hideConfirm={Boolean(result)}
    confirmDisabled={!selection.length}
    confirmLabel={t(preview ? 'access.assignmentConfirm' : 'access.assignmentPreview')}
    cancelLabel={t(result ? 'access.syncClose' : preview ? 'access.syncBack' : 'access.cancel')}
    onConfirm={confirm}
    onCancel={() => {
      if (preview && !result) { setPreview(undefined); setError('') }
      else onClose()
    }}
    description={result ? (
      <AccessResultList rows={Object.entries(result).map(([id,status]) => ({
        id, name:selected[id] ?? id, skipped:status !== 'assigned', details:describe(status),
      }))} />
    ) : preview ? (
      <div className="access-dialog__content">
        <p className="access-dialog__note">{t('access.syncOverwriteShort')}</p>
        <AccessResultList rows={Object.entries(preview.members).map(([id, { currentTemplateId, change }]) => ({
          id, name:selected[id] ?? id, skipped:Boolean(change.reason), details:<>
            <div>{t('access.assignmentCurrent', { name: templateName(currentTemplateId) })}</div>
            {change.reason ? <div>{describe(change.reason)}</div> : <>
              <div>{t('access.syncAdded', { permissions: change.added.map(permissionName).join(', ') || '—' })}</div>
              <div>{t('access.syncRemoved', { permissions: change.removed.map(permissionName).join(', ') || '—' })}</div>
            </>}
          </>,
        }))} />
      </div>
    ) : fixedMember ? (
      <div className="access-dialog__content"><strong>{fixedMember.name}</strong><p className="access-dialog__note">{t('access.syncOverwriteShort')}</p></div>
    ) : (
      <div className="access-dialog__picker">
        <div className="access-dialog__search">
          <IconSearch aria-hidden="true" />
          <TextField type="search" aria-label={t('access.assignmentSearch')} placeholder={t('access.assignmentSearch')}
            value={query.search} disabled={busy} onChange={event => setQuery({ search: event.target.value, offset: 0 })} />
        </div>
        <p className="access-dialog__count" role="status">{t('access.assignmentCount', { count: selection.length, limit: batchLimit })}</p>
        {loadError === query ? (
          <p role="alert">{t('access.assignmentLoadFailed')} <Button variant="ghost" onClick={() => setQuery({ ...query })}>
            {t('access.assignmentRetry')}
          </Button></p>
        ) : !candidates ? <p role="status">{t('access.assignmentLoading')}</p> : (
          <div className="access-dialog__members">
            {!candidates.length && <p>{t('access.assignmentEmpty')}</p>}
            {candidates.map(candidate => {
              const id = candidate.membershipId
              const checked = Object.hasOwn(selected, id)
              const disabled = busy || (!checked && (!candidate.selectable || selection.length >= batchLimit))
              const level = candidate.levelRank == null ? t('access.levelUnset') : `L${candidate.levelRank}`
              const detail = [candidate.department, candidate.position, level, candidate.currentTemplateId && templateName(candidate.currentTemplateId)].filter(Boolean).join(' · ')
              return <AccessMemberRow key={id} name={candidate.name} checked={checked} disabled={disabled}
                  details={detail} reason={candidate.reason ? describe(candidate.reason) : undefined}
                  onChange={nextChecked => setSelected(current => {
                    if (!nextChecked) {
                      const next = { ...current }
                      delete next[id]
                      return next
                    }
                    if (Object.keys(current).length >= batchLimit) return current
                    return { ...current, [id]: candidate.name }
                  })} />
            })}
          </div>
        )}
        {(query.offset > 0 || candidates?.length === pageSize) && <div className="access-dialog__pagination">
          <Button variant="ghost" disabled={busy || query.offset === 0}
            onClick={() => setQuery({ ...query, offset: query.offset - pageSize })}>{t('access.assignmentPrevious')}</Button>
          <Button variant="ghost" disabled={busy || candidates?.length !== pageSize}
            onClick={() => setQuery({ ...query, offset: query.offset + pageSize })}>{t('access.assignmentNext')}</Button>
        </div>}
      </div>
    )}
  />
}
