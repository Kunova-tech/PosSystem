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
  onClose: () => void
  returnFocusTo?: HTMLElement | null
}

export function PosDetailsDialog({ title, fields, className, intro, children, footer, onClose, returnFocusTo }: Props) {
  const { t } = useTranslation()
  const titleId = useId()
  const dialog = useRef<HTMLElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const close = useRef(onClose)
  close.current = onClose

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
    }
  }, [returnFocusTo])

  return <div className="pos-details__scrim" onMouseDown={event => {
    if (event.target === event.currentTarget) onClose()
  }}>
    <section ref={dialog} tabIndex={-1} className={['pos-details__dialog app-modal-template', className].filter(Boolean).join(' ')} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <header><div><span className="pos-details__icon" aria-hidden="true"><IconEye /></span><h2 id={titleId}>{title}</h2></div><Button ref={closeButton} variant="secondary" size="icon" aria-label={t('pos.closeDialog')} onClick={onClose}><IconX /></Button></header>
      <div className="pos-details__body">
        {intro}
        <dl className="pos-details__fields">{fields.map(field => <div key={field.label} className={field.wide ? 'pos-details__field--wide' : undefined}>
          <dt>{field.label}</dt><dd>{field.value === null || field.value === undefined || field.value === '' ? '—' : field.value}</dd>
        </div>)}</dl>
        {children}
      </div>
      <footer>{footer ?? <Button variant="secondary" onClick={onClose}>{t('pos.close')}</Button>}</footer>
    </section>
  </div>
}
