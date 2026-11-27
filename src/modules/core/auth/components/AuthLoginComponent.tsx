import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { BrandLogo } from '@/components/brand/BrandLogo'
import { CompanyIcon } from '@/components/brand/CompanyIcon'
import { LanguageSwitcher } from '@/components/navigation/LanguageSwitcher'
import { ThemeToggle } from '@/components/ui/ThemeToggle'
import '../pages/LoginPage.css'

type AuthExperienceProps = {
  title: string
  subtitle: string
  icon: ReactNode
  titleId: string
  ariaLabel: string
  children: ReactNode
  className?: string
}

export function AuthLoginComponent({ title, subtitle, icon, titleId, ariaLabel, children, className = '' }: AuthExperienceProps) {
  const { t, i18n } = useTranslation()
  const isChinese = i18n.language.toLowerCase().startsWith('zh')

  return (
    <main className={`login-experience ${className}`.trim()}>
      <header className="login-experience__topbar">
        <div className="login-experience__brand" aria-label="AIOS Nova">
          <CompanyIcon className="login-experience__brand-icon" />
          <BrandLogo />
        </div>
        <div className="login-experience__controls">
          <ThemeToggle />
          <LanguageSwitcher />
        </div>
      </header>

      <div className="login-experience__content">
        <section className={`login-experience__intro${isChinese ? ' login-experience__intro--zh' : ''}`} aria-label={ariaLabel}>
          <p className="login-experience__eyebrow"><span />{t('auth.workspaceLabel')}</p>
          <h1>{t('auth.workspaceHeadline')}</h1>
          <p className="login-experience__tagline">{t('auth.workspaceTagline')}</p>
          <div className="login-experience__art">
            <CompanyIcon alt="AIOSNOVA" />
          </div>
        </section>

        <section className="login-experience__signin" aria-labelledby={titleId}>
          <div className="login-experience__card">
            <div className="login-experience__heading">
              <span className="login-experience__key" aria-hidden="true">{icon}</span>
              <div>
                <h2 id={titleId}>{title}</h2>
                <p>{subtitle}</p>
              </div>
            </div>
            {children}
          </div>
        </section>
      </div>

      <footer className="login-experience__copyright">© 2026 AIOSNOVA</footer>
    </main>
  )
}
