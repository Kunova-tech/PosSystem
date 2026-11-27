import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { IconButton } from '@/components/ui/IconButton'
import { IconCopy, IconCircleCheck } from '@/components/icons/Icons'
import type { InvitationMfaSetup } from '../types/auth'
import './AuthenticatorQr.css'

export function AuthenticatorQr({ setup, disabled = false }: { setup: InvitationMfaSetup; disabled?: boolean }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  const [manual, setManual] = useState(false)
  const manualId = useId()
  return <div className="authenticator-qr">
    <div className="authenticator-qr__frame">
    {!manual ? <div className="invitation-mfa__qr authenticator-qr__image">
      <img width="240" height="240" alt={t('auth.invitationQrAlt')}
        src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(setup.qrCodeSvg)}`} />
    </div> : <div id={manualId} className="authenticator-qr__manual" role="region" aria-label={t('auth.invitationManualSecret')}>
      <div className="invitation-mfa__secret authenticator-qr__secret">
        <p>{t('auth.invitationManualSecret')}</p>
        <p className="authenticator-qr__manual-hint">{t('auth.authenticatorManualHint')}</p>
        <div className="authenticator-qr__key-row">
          <code className="authenticator-qr__key">{(setup.secret.match(/.{1,4}/g) ?? []).map((group, index) => <span key={index}>{group}</span>)}</code>
          <IconButton type="button" variant="ghost" className="authenticator-qr__copy" data-copied={copied} disabled={disabled}
            label={t(copied ? 'auth.invitationKeyCopied' : 'auth.invitationCopyKey')} onClick={async () => {
          try { await navigator.clipboard.writeText(setup.secret); setCopied(true); setCopyFailed(false) }
          catch { setCopyFailed(true) }
          }}>{copied ? <IconCircleCheck aria-hidden="true" /> : <IconCopy aria-hidden="true" />}</IconButton>
        </div>
        {copyFailed && <p role="status">{t('auth.mfaSetupCopyFailed')}</p>}
      </div>
    </div>}
    </div>
    <button type="button" className="authenticator-qr__toggle" disabled={disabled} aria-expanded={manual}
      aria-controls={manual ? manualId : undefined} onClick={() => setManual(value => !value)}>
      {t(manual ? 'auth.showAuthenticatorQr' : 'auth.invitationCantScan')}
    </button>
  </div>
}
