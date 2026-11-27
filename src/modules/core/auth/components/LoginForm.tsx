import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { FormField } from '@/components/ui/FormField'
import { TextField } from '@/components/ui/TextField'
import { useTranslation } from 'react-i18next'
import { useLogin } from '@/modules/core/auth/hooks/useLogin'
import './LoginForm.css'

export function LoginForm() {
  const { handleVerifyTac, isSubmitting, error } = useLogin()
  const { t } = useTranslation()
  const [email, setEmail] = useState('demo@aios.dev')
  const [emailError, setEmailError] = useState('')

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSubmitting) return
    const value = email.trim()
    const validationError = !value
      ? t('auth.emailRequired')
      : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
        ? t('auth.emailInvalid')
        : ''
    setEmailError(validationError)
    if (validationError) return
    await handleVerifyTac({ email: value, code: '123456' })
  }

  return (
    <div className="login-form">
      <form className="login-form__form" noValidate onSubmit={(event) => void handleSubmit(event)}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        <p className="login-form__demo-hint">Mock login: click Sign In to enter with demo@aios.dev.</p>
        <FormField label={t('auth.email')} htmlFor="login-email" error={emailError} className={emailError ? 'login-form__field--error' : ''}>
          <TextField
            id="login-email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder={t('auth.enterEmail')}
            value={email}
            hasError={Boolean(emailError)}
            aria-invalid={Boolean(emailError)}
            aria-describedby={emailError ? 'login-email-error' : undefined}
            onChange={(event) => {
              setEmail(event.target.value)
              setEmailError('')
            }}
            disabled={isSubmitting}
          />
        </FormField>
        <Button type="submit" fullWidth size="lg" disabled={isSubmitting}>
          {isSubmitting ? t('auth.signingIn') : t('auth.signInButton')}
        </Button>
      </form>
    </div>
  )
}
