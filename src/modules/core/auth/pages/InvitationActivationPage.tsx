import { AuthenticatorQr } from '../components/AuthenticatorQr'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { FormField } from '@/components/ui/FormField'
import { IconSend, IconShield } from '@/components/icons/Icons'
import { AuthLayout } from '@/layouts/AuthLayout'
import { activateInvitation, fetchInvitation, logout, startInvitationMfa } from '@/modules/core/auth/services/authService'
import { MfaCodeInput } from '@/modules/core/auth/components/MfaCodeInput'
import type { InvitationDetails, InvitationMfaSetup } from '@/modules/core/auth/types/auth'
import { ApiError } from '@/services/httpClient'
import { useAuthStore } from '@/stores/authStore'
import './AuthForm.css'
import './InvitationActivationPage.css'

export function InvitationActivationPage() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const [invitation, setInvitation] = useState<InvitationDetails | null>(null)
  const [failed, setFailed] = useState(false)
  const [setup, setSetup] = useState<InvitationMfaSetup | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [activated, setActivated] = useState(false)

  useEffect(() => {
    let current = true
    setInvitation(null)
    setFailed(false)
    setSetup(null)
    setCode('')
    setError(null)
    setActivated(false)
    fetchInvitation(token).then(result => {
      if (current) setInvitation(result)
    }).catch(() => {
      if (current) setFailed(true)
    })
    return () => { current = false }
  }, [token])

  function showError(err: unknown) {
    setError(t(err instanceof ApiError && err.status === 401 ? 'auth.invitationCodeInvalid'
      : err instanceof ApiError && err.status === 429 ? 'auth.invitationAttemptsExceeded'
      : 'auth.invitationActionFailed'))
  }

  async function startMfa() {
    setBusy(true)
    setError(null)
    try {
      setSetup(await startInvitationMfa(token))
    } catch (err) {
      showError(err)
    } finally {
      setBusy(false)
    }
  }

  async function activate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await activateInvitation(token, code)
      setActivated(true)
      setSetup(null)
      setCode('')
    } catch (err) {
      showError(err)
    } finally {
      setBusy(false)
    }
  }

  async function signIn() {
    setBusy(true)
    try {
      if (useAuthStore.getState().accessToken) await logout()
      navigate('/login')
    } catch (err) {
      showError(err)
    } finally {
      setBusy(false)
    }
  }

  const welcome = Boolean(invitation && !setup && !activated)

  return (
    <AuthLayout title={welcome ? undefined : t(setup ? 'auth.invitationSetupTitle' : 'auth.invitationTitle')}
      subtitle={setup ? t('auth.invitationSetupSubtitle') : undefined}
      inlineControls={Boolean(setup)}
      headerDetails={setup && invitation ? <p className="invitation-setup-email">{t('auth.invitationSettingUpFor', { email: invitation.email })}</p> : null}
      hideIcon decorations={false} wide={Boolean(setup)}>
      <div className={`auth-form-stack invitation-activation${welcome ? ' invitation-activation--welcome' : ''}`}>
        {failed ? <Alert variant="error">{t('auth.invitationUnavailable')}</Alert> : null}
        {error ? <Alert variant="error">{error}</Alert> : null}
        {!failed && !invitation ? <p>{t('auth.invitationLoading')}</p> : null}
        {invitation ? <>
          {welcome ? <header className="invitation-welcome">
            <span className="invitation-welcome__icon"><IconSend /></span>
            <h1>{t('auth.invitationWelcomeTitle')}</h1>
            <p>{t('auth.invitationJoinCompanies', { companies: [...(invitation.groups ?? []), ...invitation.companies].join(', ') })}</p>
          </header> : null}
          {!setup ? <div className="invitation-account">
            <div className="invitation-account__field">
              <p className="invitation-account__label">{t('auth.invitationEmailLabel')}</p>
              <p className="invitation-account__email">{invitation.email}</p>
            </div>
            {!activated ? <div className="invitation-account__field">
              <p className="invitation-account__label">{t('auth.invitationAssignedCompanies')}</p>
              <p className="invitation-account__email">{[...(invitation.groups ?? []), ...invitation.companies].join(', ')}</p>
            </div> : null}
          </div> : null}
          {activated ? <>
            <Alert variant="success">{t('auth.invitationActivated')}</Alert>
            <Button disabled={busy} onClick={() => void signIn()}>{t('auth.invitationSignIn')}</Button>
          </> : <form className="auth-form" onSubmit={event => void activate(event)}>
            {!setup ? <div className="invitation-security">
              <IconShield />
              <div>
                <h2>{t('auth.invitationSecureTitle')}</h2>
                <p>{t(invitation.requireMfa ? 'auth.invitationSecureHint' : 'auth.invitationActivateHint')}</p>
              </div>
            </div> : null}
            {invitation.requireMfa && !setup ? (
              <Button type="button" fullWidth disabled={busy} onClick={() => void startMfa()}>
                {t(busy ? 'auth.preparingSetup' : 'auth.invitationSetupContinue')}
              </Button>
            ) : setup ? <div className="invitation-mfa">
              <aside className="invitation-mfa__scan" aria-labelledby="activation-scan-title">
                <h2 id="activation-scan-title"><span className="invitation-mfa__step" aria-hidden="true">1</span><span>{t('auth.loginMfaScanTitle')}</span></h2>
                <p>{t('auth.loginMfaScanHint')}</p>
                <AuthenticatorQr setup={setup} disabled={busy} />
              </aside>
              <section className="invitation-mfa__verify" aria-label={t('auth.verificationCode')}>
                <FormField label={<span className="invitation-mfa__step-label"><span className="invitation-mfa__step" aria-hidden="true">2</span>{t('auth.invitationVerifyAccount')}</span>}
                  htmlFor="activation-mfa-code" hint={t('auth.mfaLatestCodeHint')}>
                  <p className="invitation-mfa__verify-description">{t('auth.invitationVerifyCodeHint')}</p>
                  <MfaCodeInput id="activation-mfa-code" value={code} onChange={setCode} disabled={busy}
                    hasError={Boolean(error)} segmented />
                </FormField>
                <Button type="submit" fullWidth disabled={busy || code.length !== 6}>
                  {t(busy ? 'auth.invitationActivating' : 'auth.invitationVerifyActivate')}
                </Button>
              </section>
            </div> : (
              <Button type="submit" fullWidth disabled={busy || (invitation.requireMfa && code.length !== 6)}>
                {t(busy ? 'auth.invitationActivating' : 'auth.invitationActivate')}
              </Button>
            )}
          </form>}
          {!activated ? <p className="invitation-expiry" title={new Date(invitation.expiresAt).toLocaleString(i18n.language)}>{t('auth.invitationExpires', {
            date: new Date(invitation.expiresAt).toLocaleDateString(i18n.language, {
              day: 'numeric', month: 'short', year: 'numeric',
            }),
          })}</p> : null}
        </> : null}
      </div>
    </AuthLayout>
  )
}
