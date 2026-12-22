import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/Button'
import { useTranslation } from 'react-i18next'
import { APP_LOCALE_OPTIONS, type AppLocale, useLocaleStore } from '@/stores/localeStore'
import './LanguageSwitcher.css'

function IconGlobe() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="M3 12h18M12 3c2.5 2.8 3.8 6 3.8 9s-1.3 6.2-3.8 9c-2.5-2.8-3.8-6-3.8-9s1.3-6.2 3.8-9Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function IconChevron() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden>
      <path d="M4 6.2 8 10l4-3.8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function LanguageSwitcher({ iconOnly = false }: { iconOnly?: boolean }) {
  const Trigger = iconOnly ? Button : 'button'
  const { t } = useTranslation()
  const locale = useLocaleStore((state) => state.locale)
  const setLocale = useLocaleStore((state) => state.setLocale)
  const [open, setOpen] = useState(false)
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number } | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLUListElement>(null)
  const listId = useId()
  const selected = APP_LOCALE_OPTIONS.find((item) => item.value === locale) ?? APP_LOCALE_OPTIONS[0]!

  useEffect(() => {
    if (!open) {
      return
    }

    function updateMenuPosition() {
      const trigger = rootRef.current?.querySelector('button')
      if (!trigger) return
      const rect = trigger.getBoundingClientRect()
      const menuWidth = 184
      const menuHeight = Math.min(APP_LOCALE_OPTIONS.length * 44 + 12, 256)
      const gap = 0
      const spaceBelow = window.innerHeight - rect.bottom - gap
      const spaceAbove = rect.top - gap
      const openAbove = spaceBelow < menuHeight && spaceAbove > spaceBelow
      const desiredTop = openAbove ? rect.top - menuHeight - gap : rect.bottom + gap
      setMenuPosition({
        top: Math.max(8, Math.min(desiredTop, window.innerHeight - menuHeight - 8)),
        left: Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8)),
      })
    }

    updateMenuPosition()

    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node) && !menuRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('resize', updateMenuPosition)
    window.addEventListener('scroll', updateMenuPosition, true)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('resize', updateMenuPosition)
      window.removeEventListener('scroll', updateMenuPosition, true)
    }
  }, [open])

  return (
    <div className={iconOnly ? 'language-switcher language-switcher--icon' : 'language-switcher'} ref={rootRef}>
      <Trigger
        {...(iconOnly ? { variant: 'secondary' as const, size: 'icon' as const } : {})}
        type="button"
        className={[iconOnly ? 'language-switcher__icon-trigger' : 'language-switcher__trigger', open ? 'is-open' : ''].filter(Boolean).join(' ')}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={t('language.label')}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="language-switcher__globe">
          <IconGlobe />
        </span>
        {!iconOnly && <span className="language-switcher__label">{selected.label}</span>}
        <span className="language-switcher__chevron" aria-hidden>
          <IconChevron />
        </span>
      </Trigger>

      {open && menuPosition ? createPortal(
        <ul
          ref={menuRef}
          className="language-switcher__menu language-switcher__menu--portal"
          id={listId}
          role="listbox"
          aria-label={t('language.label')}
          style={{ top: menuPosition.top, left: menuPosition.left }}
        >
          {APP_LOCALE_OPTIONS.map((option) => {
            const selectedOption = option.value === locale
            return (
              <li key={option.value} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={selectedOption}
                  className={['language-switcher__option', selectedOption ? 'is-selected' : '']
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => {
                    setLocale(option.value as AppLocale)
                    setOpen(false)
                  }}
                >
                  <span>{option.label}</span>
                  {selectedOption ? <span className="language-switcher__check" aria-hidden /> : null}
                </button>
              </li>
            )
          })}
        </ul>,
        document.body,
      ) : null}
    </div>
  )
}
