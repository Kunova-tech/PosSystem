import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { IconShield } from '@/components/icons/Icons'
import { Button } from '@/components/ui/Button'
import { FormField } from '@/components/ui/FormField'
import { ApiError } from '@/services/httpClient'
import { useAuthStore } from '@/stores/authStore'
import { AuthLoginComponent } from '../components/AuthLoginComponent'
import { AuthenticatorQr } from '../components/AuthenticatorQr'
import { MfaCodeInput } from '../components/MfaCodeInput'
import { startLoginMfaSetup, confirmLoginMfaSetup } from '../services/authService'
import { postAuthPath, type InvitationMfaSetup } from '../types/auth'
import './AuthForm.css'
import './MfaChallengePage.css'
import './LoginMfaSetupPage.css'

export function LoginMfaSetupPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const ticket = useAuthStore(state => state.mfaSetupTicket)
  const signedIn = useAuthStore(state => Boolean(state.accessToken))
  const [setup, setSetup] = useState<InvitationMfaSetup | null>(null)
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [terminal, setTerminal] = useState(false)
  const [errorKey, setErrorKey] = useState('')
  const [revision, setRevision] = useState(0)
  const inFlight = useRef(false)

  function fail(error: unknown, starting: boolean) {
    const status = error instanceof ApiError ? error.status : undefined
    const restart = status === 403 || status === 409 || status === 410 || status === 429 || starting && status === 401
    setErrorKey(restart ? 'auth.loginMfaSetupRestart' : status === 401 ? 'auth.invitationCodeInvalid' : 'auth.loginMfaSetupFailed')
    if (restart) {
      setTerminal(true); setSetup(null)
      useAuthStore.getState().setMfaSetupTicket(null)
    }
  }

  useEffect(() => {
    if (!ticket && !terminal) navigate(signedIn ? postAuthPath() : '/login', { replace: true })
  }, [ticket, terminal, signedIn, navigate])

  useEffect(() => {
    if (!ticket) return
    const controller = new AbortController()
    setLoading(true); setErrorKey(''); setSetup(null)
    startLoginMfaSetup(ticket, controller.signal).then(result => {
      if (!controller.signal.aborted) setSetup(result)
    }).catch(error => { if (!controller.signal.aborted) fail(error, true) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [ticket, revision])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!ticket || !setup || terminal || inFlight.current || code.length !== 6) return
    inFlight.current = true; setBusy(true); setErrorKey('')
    try { await confirmLoginMfaSetup(ticket, code); navigate(postAuthPath(), { replace: true }) }
    catch (error) { fail(error, false) }
    finally { inFlight.current = false; setBusy(false) }
  }

  if (!ticket && !terminal) return null
  return <AuthLoginComponent className="login-mfa-setup" title={t('auth.loginMfaSetupTitle')} subtitle={t('auth.loginMfaSetupSubtitle')}
    ariaLabel={t('auth.workspaceLabel')} titleId="login-mfa-setup-title" icon={<IconShield />}>
    <form className="auth-form mfa-challenge" onSubmit={event => void submit(event)}>
      {loading && !terminal && <p role="status">{t('auth.preparingSetup')}</p>}
      {setup && <section className="login-mfa-setup__scan" aria-labelledby="login-mfa-scan-title">
        <div className="login-mfa-setup__step">
          <span className="login-mfa-setup__number" aria-hidden="true">1</span>
          <div><h3 id="login-mfa-scan-title">{t('auth.loginMfaScanTitle')}</h3><p>{t('auth.loginMfaScanHint')}</p></div>
        </div>
        <AuthenticatorQr setup={setup} disabled={busy} />
      </section>}
      {errorKey && <p role="alert" className="ui-form-field__error">{t(errorKey)}</p>}
      {!loading && !setup && !terminal && <Button type="button" variant="secondary" onClick={() => setRevision(value => value + 1)}>{t('auth.loginMfaSetupRetry')}</Button>}
      {setup && <>
        <FormField className="login-mfa-setup__verify" label={<span className="login-mfa-setup__step">
          <span className="login-mfa-setup__number" aria-hidden="true">2</span>{t('auth.verificationCode')}
        </span>} htmlFor="login-mfa-setup-code" hint={t('auth.mfaLatestCodeHint')}>
          <MfaCodeInput id="login-mfa-setup-code" value={code} onChange={setCode} disabled={busy} hasError={Boolean(errorKey)} segmented />
        </FormField>
        <Button type="submit" fullWidth size="lg" disabled={busy || code.length !== 6}>
          {t(busy ? 'auth.verifying' : 'auth.mfaVerifyContinue')}
        </Button>
      </>}
      <Link className="mfa-challenge__back" to="/login" onClick={event => {
        if (busy) { event.preventDefault(); return }
        useAuthStore.getState().setMfaSetupTicket(null)
      }}>{t('auth.backToSignIn')}</Link>
    </form>
  </AuthLoginComponent>
}
