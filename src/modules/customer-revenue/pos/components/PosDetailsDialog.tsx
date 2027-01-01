import { useEffect, useId, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { IconEye, IconX } from '@/components/icons/Icons'
import './PosDetailsDialog.css'

export type PosDetailField = {
  label: string
  value: ReactNode
  wide?: boolean
}

type Props = {
  title: string
  fields: PosDetailField[]
  className?: string
  intro?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  icon?: ReactNode
  role?: 'dialog' | 'alertdialog'
  busy?: boolean
  onClose: () => void
  returnFocusTo?: HTMLElement | null
}

export function PosDetailsDialog({ title, fields, className, intro, children, footer, icon, role = 'dialog', busy, onClose, returnFocusTo }: Props) {
  const { t } = useTranslation()
  const titleId = useId()
  const bodyId = useId()
  const dialog = useRef<HTMLElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const close = useRef(onClose)
  close.current = () => { if (!busy) onClose() }

  useEffect(() => {
    const previous = returnFocusTo ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    closeButton.current?.focus()
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        close.current()
      }
      if (event.key !== 'Tab') return
      const controls = Array.from(dialog.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], [tabindex="0"]',
      ) ?? []).filter(control => control.getClientRects().length > 0)
      const first = controls[0], last = controls[controls.length - 1]
      if (!first) { event.preventDefault(); dialog.current?.focus(); return }
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      if (previous?.isConnected) previous.focus()
      else if (role === 'alertdialog') document.querySelector<HTMLElement>('main button:not(:disabled), main a[href]')?.focus()
    }
  }, [returnFocusTo, role])

  return <div className="pos-details__scrim" onMouseDown={event => {
    if (event.target === event.currentTarget) close.current()
  }}>
    <section ref={dialog} tabIndex={-1} className={['pos-details__dialog app-modal-template', className].filter(Boolean).join(' ')} role={role} aria-modal="true" aria-busy={busy} aria-labelledby={titleId} aria-describedby={role === 'alertdialog' ? bodyId : undefined}>
      <header><div><span className="pos-details__icon" aria-hidden="true">{icon ?? <IconEye />}</span><h2 id={titleId}>{title}</h2></div><Button ref={closeButton} variant="secondary" size="icon" aria-label={t('pos.closeDialog')} disabled={busy} onClick={() => close.current()}><IconX /></Button></header>
      <div id={bodyId} className="pos-details__body">
        {intro}
        <dl className="pos-details__fields">{fields.map(field => <div key={field.label} className={field.wide ? 'pos-details__field--wide' : undefined}>
          <dt>{field.label}</dt><dd>{field.value === null || field.value === undefined || field.value === '' ? '—' : field.value}</dd>
        </div>)}</dl>
        {children}
      </div>
      <footer>{footer ?? <Button variant="secondary" disabled={busy} onClick={() => close.current()}>{t('pos.close')}</Button>}</footer>
    </section>
  </div>
}
