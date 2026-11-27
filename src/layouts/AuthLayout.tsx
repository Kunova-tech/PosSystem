import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BrandLogo } from '@/components/brand/BrandLogo'
import { LanguageSwitcher } from '@/components/navigation/LanguageSwitcher'
import { ThemeToggle } from '@/components/ui/ThemeToggle'
import './AuthLayout.css'

type AuthLayoutProps = {
  title?: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
  headerContent?: ReactNode
  headerDetails?: ReactNode
  inlineControls?: boolean
  wide?: boolean
  compact?: boolean
  hideIcon?: boolean
  login?: boolean
  decorations?: boolean
}

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
  headerContent,
  headerDetails,
  inlineControls = false,
  wide = false,
  compact = false,
  hideIcon = false,
  login = false,
  decorations = true,
}: AuthLayoutProps) {
  const panelClass = [
    'auth-layout__panel',
    wide ? 'auth-layout__panel--wide' : '',
    compact ? 'auth-layout__panel--compact' : '',
    login ? 'auth-layout__panel--login' : '',
  ]
    .filter(Boolean)
    .join(' ')

  const controls = <div className="auth-layout__locale">
    {headerContent}
    <ThemeToggle />
    <LanguageSwitcher />
  </div>

  return (
    <div className="auth-layout">
      {decorations && <>
      <div className="auth-layout__glow auth-layout__glow--one" aria-hidden />
      <div className="auth-layout__glow auth-layout__glow--two" aria-hidden />
      <div className="auth-layout__arcs" aria-hidden>
        <span />
        <span />
        <span />
      </div>
      </>}

      <Link to="/login" className="auth-layout__brand-mark">
        <BrandLogo compact />
      </Link>

      <div className={panelClass}>
        {inlineControls ? null : controls}

        {login || compact || hideIcon ? null : (
          <div className="auth-layout__feature-icon" aria-hidden>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M10 7H7a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-1" />
              <path d="M14 7h3v3" />
              <path d="M10 14 17 7" />
            </svg>
          </div>
        )}

        {title ? (
          <header className={'auth-layout__header'+(inlineControls ? ' auth-layout__header--inline' : '')}>
            <div className="auth-layout__heading">
              <h1 className="auth-layout__title">{title}</h1>
              {subtitle ? <p className="auth-layout__subtitle">{subtitle}</p> : null}
              {headerDetails}
            </div>
            {inlineControls ? controls : null}
          </header>
        ) : null}

        <div className="auth-layout__body">{children}</div>
        {footer ? <footer className="auth-layout__footer">{footer}</footer> : null}
      </div>
    </div>
  )
}
