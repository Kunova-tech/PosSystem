import { LoginForm } from '@/modules/core/auth/components/LoginForm'
import { AuthLoginComponent } from '@/modules/core/auth/components/AuthLoginComponent'
import { useTranslation } from 'react-i18next'

export function LoginPage() {
  const { t } = useTranslation()
  return (
    <AuthLoginComponent title={t('auth.welcomeBack')} subtitle={t('auth.workspaceSignInSubtitle')} ariaLabel={t('auth.workspaceLabel')} titleId="login-title" icon={<svg viewBox="0 0 24 24" fill="none"><circle cx="15.5" cy="8.5" r="5.5"/><path d="m11.6 12.4-8.1 8.1v-3h3v-3h3l2.1-2.1"/></svg>}>
      <LoginForm />
    </AuthLoginComponent>
  )
}
