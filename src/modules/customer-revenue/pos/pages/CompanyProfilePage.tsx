import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { FileDropZone } from '@/components/ui/FileDropZone'
import { FormField } from '@/components/ui/FormField'
import { TablePanel } from '@/components/ui/TablePanel'
import { TextField } from '@/components/ui/TextField'
import { ApiError } from '@/services/httpClient'
import { useAuthStore } from '@/stores/authStore'
import { useCompanyStore } from '@/stores/companyStore'
import { fetchCompanyProfile, saveCompanyProfile, type CompanyProfile } from '../services/companyProfileService'
import { PosDirectoryState } from '../components/PosDirectoryState'
import { catalogImageMaxBytes } from '../services/catalogImageLimits'
import './CategoriesPage.css'
import './PosDirectory.css'
import './PosLayoutPage.css'
import './CompanyProfilePage.css'

const storedLogoMaxBytes = 512 * 1024
const storedLogoMaxEdge = 2048
const registrationFields = ['ssmRegistrationNo', 'oldRegistrationNo', 'sstRegistrationNo'] as const

async function prepareLogo(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  try {
    const longestEdge = Math.max(bitmap.width, bitmap.height)
    if (longestEdge <= storedLogoMaxEdge && file.size <= storedLogoMaxBytes) return file

    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Logo resizing is unavailable.')

    for (let edge = Math.min(longestEdge, storedLogoMaxEdge); edge >= 1; edge = Math.floor(edge / 2)) {
      canvas.width = Math.max(1, Math.round(bitmap.width * edge / longestEdge))
      canvas.height = Math.max(1, Math.round(bitmap.height * edge / longestEdge))
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const resized = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(blob => {
          if (blob) resolve(blob)
          else reject(new Error('Logo encoding failed.'))
        }, file.type, 0.9)
      })
      if (resized.size <= storedLogoMaxBytes) return resized
    }
    throw new Error('Logo exceeds the storage limit.')
  } finally {
    bitmap.close()
  }
}

function readLogo(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

export function CompanyProfilePage() {
  const { t } = useTranslation()
  const companyId = useCompanyStore(state => state.companyId)
  const ready = useCompanyStore(state => state.catalogReady)
  const company = useCompanyStore(state => state.companies.find(option => option.value === companyId))

  return (
    <div className="pos-categories">
      <TablePanel className="pos-categories__panel pos-layout-editor company-profile"
        aria-label={t('nav.customer-revenue.pos.settings.company-profile', { defaultValue: 'Company Profile' })}>
        {!ready ? <PosDirectoryState message={t('common.loading')} /> : company ? (
          <CompanyProfileForm key={company.value} companyId={company.value} />
        ) : <PosDirectoryState message={t('pos.companyProfile.selectCompany')} />}
      </TablePanel>
    </div>
  )
}

function CompanyProfileForm({ companyId }: { companyId: string }) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<CompanyProfile | null>(null)
  const [logoFiles, setLogoFiles] = useState<File[]>([])
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [feedback, setFeedback] = useState<'saved' | 'saveFailed' | 'logoInvalid' | null>(null)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const logoFile = logoFiles[0]

  useEffect(() => {
    const controller = new AbortController()
    void fetchCompanyProfile(companyId, controller.signal).then(profile => {
      if (!controller.signal.aborted) setDraft(profile)
    }).catch(() => {
      if (!controller.signal.aborted) setLoadError(true)
    })
    return () => controller.abort()
  }, [companyId, attempt])

  useEffect(() => {
    if (!logoFile) {
      setLogoPreview(null)
      return
    }
    const url = URL.createObjectURL(logoFile)
    setLogoPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [logoFile])

  if (loadError) return (
    <PosDirectoryState error message={t('pos.companyProfile.loadFailed')} onRetry={() => {
      setLoadError(false)
      setAttempt(attempt + 1)
    }} />
  )
  if (!draft) return <PosDirectoryState message={t('common.loading')} />

  const profile = draft
  const preview = logoFile ? logoPreview : profile.logo

  function updateField(field: keyof CompanyProfile, value: string | null) {
    setDraft({ ...profile, [field]: value })
    setFeedback(null)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (savingRef.current || !profile.name.trim()) return
    const token = useAuthStore.getState().accessToken
    savingRef.current = true
    setSaving(true)
    setFeedback(null)
    try {
      let logo = profile.logo
      if (logoFile) {
        try {
          logo = await readLogo(await prepareLogo(logoFile))
        } catch {
          setFeedback('logoInvalid')
          return
        }
      }
      if (useAuthStore.getState().accessToken !== token) return
      const updated = await saveCompanyProfile(companyId, { ...profile, logo })
      if (useAuthStore.getState().accessToken !== token) return
      useCompanyStore.getState().renameCompany(companyId, updated.name)
      setDraft(updated)
      setLogoFiles([])
      setFeedback('saved')
    } catch (error) {
      setFeedback(logoFile && error instanceof ApiError && error.status === 400 ? 'logoInvalid' : 'saveFailed')
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return (
    <form className="company-profile__form" onSubmit={submit}>
      <div className="pos-layout-editor__workspace">
        <section className="pos-layout-editor__preview-panel">
          <h2>{t('pos.companyProfile.logo')}</h2>
          <div className="company-profile__logo">
            {preview && <img className="company-profile__logo-preview" src={preview} alt={t('pos.companyProfile.logo')} />}
            <FileDropZone value={logoFiles} onChange={files => { setLogoFiles(files); setFeedback(null) }}
              disabled={saving} accept="image/png,image/jpeg" maxSizeBytes={catalogImageMaxBytes} hint={t('pos.companyProfile.logoHint')} />
            {profile.logo && !logoFile && (
              <Button variant="secondary" disabled={saving} onClick={() => updateField('logo', null)}>
                {t('pos.companyProfile.removeLogo')}
              </Button>
            )}
          </div>
        </section>
        <section className="pos-layout-editor__preview-panel company-profile__details">
          <FormField label={t('pos.companyProfile.name')} htmlFor="profile-name" className="company-profile__wide">
            <TextField id="profile-name" autoComplete="organization" required maxLength={150} disabled={saving}
              value={profile.name} onChange={event => updateField('name', event.target.value)} />
          </FormField>
          <FormField label={t('pos.companyProfile.address')} htmlFor="profile-address" className="company-profile__wide">
            <textarea id="profile-address" className="ui-text-field" autoComplete="street-address" rows={3}
              maxLength={500} disabled={saving} value={profile.address} onChange={event => updateField('address', event.target.value)} />
          </FormField>
          <div className="company-profile__fields">
            {registrationFields.map(field => (
              <FormField key={field} label={t(`pos.companyProfile.${field}`)} htmlFor={`profile-${field}`}>
                <TextField id={`profile-${field}`} maxLength={50} disabled={saving} autoComplete="off"
                  value={profile[field] ?? ''} onChange={event => updateField(field, event.target.value)} />
              </FormField>
            ))}
            <FormField label={t('pos.companyProfile.phone')} htmlFor="profile-phone">
              <TextField id="profile-phone" type="tel" autoComplete="tel" maxLength={50} disabled={saving}
                value={profile.phone} onChange={event => updateField('phone', event.target.value)} />
            </FormField>
            <FormField label={t('auth.email')} htmlFor="profile-email">
              <TextField id="profile-email" type="email" autoComplete="email" maxLength={254} disabled={saving}
                value={profile.email} onChange={event => updateField('email', event.target.value)} />
            </FormField>
          </div>
        </section>
        
      </div>
      <div className="pos-layout-editor__actions">
        <Button type="submit" disabled={saving || !profile.name.trim()}>{t(saving ? 'pos.companyProfile.saving' : 'common.saveChanges')}</Button>
        {feedback && <p role={feedback === 'saved' ? 'status' : 'alert'}>{t(`pos.companyProfile.${feedback}`)}</p>}
      </div>
    </form>
  )
}
