import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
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
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [removeLogo, setRemoveLogo] = useState(false)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const [failedPreview, setFailedPreview] = useState<string | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [feedback, setFeedback] = useState<'saved' | 'saveFailed' | 'logoInvalid' | null>(null)
  const [nameValidationShown, setNameValidationShown] = useState(false)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const invalidLogo = logoFile && (
    !['image/jpeg', 'image/png'].includes(logoFile.type) || !logoFile.size || logoFile.size > catalogImageMaxBytes
  )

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
    if (!logoFile || invalidLogo) {
      setLogoPreview(null)
      return
    }
    const url = URL.createObjectURL(logoFile)
    setLogoPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [logoFile, invalidLogo])

  if (loadError) return (
    <PosDirectoryState error message={t('pos.companyProfile.loadFailed')} onRetry={() => {
      setLoadError(false)
      setAttempt(attempt + 1)
    }} />
  )
  if (!draft) return <PosDirectoryState message={t('common.loading')} />

  const profile = draft
  const nameError = nameValidationShown && !profile.name.trim() ? t('pos.companyProfile.nameRequired') : undefined
  const preview = logoFile ? logoPreview : removeLogo ? null : profile.logo

  function updateField(field: keyof CompanyProfile, value: string | null) {
    setDraft({ ...profile, [field]: value })
    setFeedback(null)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (savingRef.current || invalidLogo) return
    if (!profile.name.trim()) {
      setNameValidationShown(true)
      setFeedback(null)
      return
    }
    const token = useAuthStore.getState().accessToken
    savingRef.current = true
    setSaving(true)
    setFeedback(null)
    try {
      let logo = removeLogo ? null : profile.logo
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
      setLogoFile(null)
      setRemoveLogo(false)
      setNameValidationShown(false)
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
        <section className="pos-photo-upload" aria-labelledby="company-logo-title">
          <h3 id="company-logo-title"><label htmlFor="company-logo-image">{t('pos.companyProfile.logo')}</label></h3>
          <span className="pos-photo-upload__preview">
            {preview && failedPreview !== preview
              ? <img src={preview} alt={t('pos.companyProfile.logo')} onError={() => setFailedPreview(preview)} />
              : <span aria-hidden="true">🏢</span>}
          </span>
          <small id="company-logo-formats">{t('pos.companyProfile.logoHint')}</small>
          <input id="company-logo-image" type="file" accept="image/jpeg,image/png" disabled={saving}
            aria-describedby="company-logo-formats" onChange={event => {
              const file = event.target.files?.[0]
              if (file) {
                setLogoFile(file)
                setRemoveLogo(false)
                setFeedback(null)
              }
              event.target.value = ''
            }} />
          {logoFile && <small>{logoFile.name}</small>}
          {logoFile && <Button variant="secondary" disabled={saving} onClick={() => {
            setLogoFile(null)
            setFeedback(null)
          }}>{t('pos.clearItemImage')}</Button>}
          {profile.logo && <Button variant="secondary" disabled={saving} onClick={() => {
            setLogoFile(null)
            setRemoveLogo(!removeLogo)
            setFeedback(null)
          }}>{t(removeLogo ? 'pos.undoImageRemoval' : 'pos.companyProfile.removeLogo')}</Button>}
          {invalidLogo && <small className="pos-photo-upload__error" role="alert">{t('pos.companyProfile.logoInvalid')}</small>}
        </section>
        <section className="pos-layout-editor__preview-panel company-profile__details">
          <FormField label={<>{t('pos.companyProfile.name')} <b className="company-profile__required" aria-hidden="true">*</b></>}
            htmlFor="profile-name" error={nameError} className="company-profile__wide">
            <TextField id="profile-name" autoComplete="organization" required maxLength={150} disabled={saving}
              hasError={!!nameError} aria-invalid={!!nameError} aria-describedby={nameError ? 'profile-name-error' : undefined}
              onInvalid={event => {
                event.preventDefault()
                setNameValidationShown(true)
                setFeedback(null)
              }}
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
        {feedback && <p role={feedback === 'saved' ? 'status' : 'alert'}>{t(`pos.companyProfile.${feedback}`)}</p>}
        <Button className="pos-layout-editor__save" type="submit" disabled={saving || !!invalidLogo}>
          {t(saving ? 'pos.companyProfile.saving' : 'common.saveChanges')}
        </Button>
      </div>
    </form>
  )
}
