import { StrictMode, useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Outlet, Route, Routes } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { PosFeDemoPage } from '@/modules/customer-revenue/pos/fe-demo/PosFeDemoPage'
import { startPreviewSession } from '@/mocks/previewSession'
import { ensureMocking } from '@/mocks/runtime'
import { apiRequest } from '@/services/httpClient'
import { useCompanyBootstrap } from '@/stores/useCompanyBootstrap'
import { type PosCatalogContext } from '@/modules/customer-revenue/pos/services/posCatalogService'
import { applyTheme, useThemeStore } from '@/stores/themeStore'
import { ToastHost } from '@/components/ui/Toast'
import { ModalBackdropGuard } from '@/components/ui/ModalBackdropGuard'
import { AuthLoginComponent } from '@/modules/core/auth/components/AuthLoginComponent'
import { Button } from '@/components/ui/Button'
import { FormField } from '@/components/ui/FormField'
import { TextField } from '@/components/ui/TextField'
import { Alert } from '@/components/ui/Alert'
import { LanguageToggle } from '@/components/ui/LanguageToggle'
import '@/i18n'
import '@/design-system/global.css'
import '@/components/ui/ModalTemplate.css'
import './posfedemo.css'

function CatalogRoute({ onLogout, catalogId }: { onLogout: () => void; catalogId: number }) {
  const { t } = useTranslation()
  useCompanyBootstrap()
  const [catalog, setCatalog] = useState<PosCatalogContext | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setCatalog(null)
      setError('')
    const id = String(catalogId)
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) {
      setError('pos.entryCatalogNotConfigured')
      return
    }
    void apiRequest<{ id: number; companyId: number | null; groupId: number | null }>(
      `/api/pos-catalogs/${id}`, { signal: controller.signal, cache: 'no-store' },
    ).then(result => {
      if (controller.signal.aborted) return
      const ownerId = result.companyId ?? result.groupId
      if (result.id !== Number(id) || !Number.isSafeInteger(ownerId) || Number(ownerId) <= 0 ||
          (result.companyId !== null && result.groupId !== null)) throw new Error('Invalid catalog response')
      // The configured catalog is authoritative; ignore the management app selection.
      setCatalog({ catalogId: result.id, type: result.companyId !== null ? 'company' : 'group', id: String(ownerId) })
    }).catch(() => {
      if (!controller.signal.aborted) setError('pos.entryCatalogLoadFailed')
    })
    return () => controller.abort()
  }, [reload, catalogId])
  const logoutButton = <button type="button" className="waiter-demo__back" onClick={onLogout}>{t('pos.entryLogout')}</button>
  if (error) return <div className="waiter-demo">{logoutButton}<LanguageToggle /><p role="alert">{t(error)}</p><button onClick={() => setReload(value => value + 1)}>{t('pos.retry')}</button></div>
  return <Outlet context={{ catalog, loading: !catalog, error: false, retry: () => setReload(value => value + 1) }} />
}

function PosDemoApp() {
  const { t } = useTranslation()
  // Keep this demo login separate from the management app's persisted session.
  const [loggedIn, setLoggedIn] = useState(false)
  const [catalogId, setCatalogId] = useState(0)
  const [busy, setBusy] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [validationAttempted, setValidationAttempted] = useState(false)
  const usernameError = validationAttempted && !username.trim() ? t('pos.entryUsernameRequired') : ''
  const passwordError = validationAttempted && !password ? t('pos.entryPasswordRequired') : ''
  async function login(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setValidationAttempted(true)
    setError('')
    if (!username.trim() || !password) {
      document.getElementById(!username.trim() ? 'pos-username' : 'pos-password')?.focus()
      return
    }
    setBusy(true)
    try {
      const response = await fetch('/api/pos-entry/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ username, password }),
      })
      if (!response.ok) {
        setError(response.status === 401 ? 'pos.entryInvalidCredentials' : 'pos.entryLoginNotConfigured')
        return
      }
      const result = await response.json() as { catalogId: number }
      if (!Number.isSafeInteger(result.catalogId) || result.catalogId <= 0) throw new Error('Invalid catalog')
      setCatalogId(result.catalogId)
      startPreviewSession()
      setPassword('')
      setError('')
      setValidationAttempted(false)
      setLoggedIn(true)
    } catch {
      setError('pos.entryCatalogLoadFailed')
    } finally { setBusy(false) }
  }
  function logout() { setLoggedIn(false); setPassword(''); setError(''); setValidationAttempted(false) }
  return <BrowserRouter basename="/pos">
    {loggedIn ? <Routes><Route element={<CatalogRoute onLogout={logout} catalogId={catalogId} />}>
      <Route path="*" element={<PosFeDemoPage back={<button type="button" className="waiter-demo__back" onClick={logout}>{t('pos.entryLogout')}</button>} />} />
    </Route></Routes> : <AuthLoginComponent className="pos-demo-login" title={t('auth.welcomeBack')} subtitle={t('auth.workspaceSignInSubtitle')} ariaLabel={t('auth.workspaceLabel')} titleId="pos-login-title" icon={<svg viewBox="0 0 24 24" fill="none"><circle cx="15.5" cy="8.5" r="5.5"/><path d="m11.6 12.4-8.1 8.1v-3h3v-3h3l2.1-2.1"/></svg>}>
      <form className="pos-demo-login__form" noValidate onSubmit={login}>
        {error && <Alert variant="error">{t(error)}</Alert>}
        <FormField label={t('pos.entryUsername')} htmlFor="pos-username" error={usernameError}><TextField id="pos-username" autoComplete="username" value={username} hasError={Boolean(usernameError || error)} aria-invalid={Boolean(usernameError || error)} aria-describedby={usernameError ? 'pos-username-error' : undefined} onChange={event => { setUsername(event.target.value); setError('') }} required /></FormField>
        <FormField label={t('pos.entryPassword')} htmlFor="pos-password" error={passwordError}><TextField id="pos-password" type="password" autoComplete="current-password" value={password} hasError={Boolean(passwordError || error)} aria-invalid={Boolean(passwordError || error)} aria-describedby={passwordError ? 'pos-password-error' : undefined} onChange={event => { setPassword(event.target.value); setError('') }} required /></FormField>
        <Button type="submit" fullWidth disabled={busy}>{t('auth.signInButton')}</Button>
      </form>
    </AuthLoginComponent>}
    <ToastHost /><ModalBackdropGuard />
  </BrowserRouter>
}

applyTheme(useThemeStore.getState().theme)
void ensureMocking().then(() => {
  createRoot(document.getElementById('root')!).render(<StrictMode><PosDemoApp /></StrictMode>)
})

