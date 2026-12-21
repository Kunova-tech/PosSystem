import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { createPortal } from 'react-dom'
import { Button } from './Button'
import './ModalBackdropGuard.css'

type PendingClose = { modal: HTMLElement; target: HTMLElement; save: HTMLButtonElement }

function snapshot(modal: HTMLElement) {
  return JSON.stringify(Array.from(modal.querySelectorAll('input,textarea,select,[role="combobox"],[aria-pressed],[role="checkbox"],[contenteditable="true"],.sidebar-select__trigger,img')).map(element => {
    if (element instanceof HTMLInputElement) return [element.id, element.type, element.value, element.checked, Array.from(element.files ?? []).map(file => [file.name, file.size, file.lastModified])]
    if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return [element.id, element.value]
    if (element instanceof HTMLImageElement) return element.getAttribute('src')
    return [element.id, element.textContent, element.getAttribute('aria-pressed'), element.getAttribute('aria-checked')]
  }))
}

/** Protect editable modal forms when their backdrop is clicked. */
export function ModalBackdropGuard() {
  const { t } = useTranslation()
  const [pending, setPending] = useState<PendingClose | null>(null)
  const pendingRef = useRef<PendingClose | null>(null)
  const promptRef = useRef<HTMLDialogElement>(null)
  const replay = useRef(false)

  useEffect(() => {
    const baselines = new WeakMap<HTMLElement, string>()
    const edited = new WeakSet<HTMLElement>()
    const selector = '.app-modal-template[aria-modal="true"], dialog.app-modal-template[open]'
    function scan() {
      document.querySelectorAll<HTMLElement>(selector).forEach(modal => {
        if (!edited.has(modal) && modal.getClientRects().length) baselines.set(modal, snapshot(modal))
      })
    }
    scan()
    const observer = new MutationObserver(scan)
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'value', 'src', 'aria-checked', 'aria-pressed'] })
    function markEdited(event: Event) {
      const target = event.target
      if (!(target instanceof HTMLElement)) return
      const modal = target.closest<HTMLElement>(selector)
      if (modal && !edited.has(modal)) { baselines.set(modal, snapshot(modal)); edited.add(modal) }
    }
    function guard(event: MouseEvent) {
      if (replay.current) return
      if (pendingRef.current) return
      const target = event.target
      if (!(target instanceof HTMLElement)) return
      const modals = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(modal => modal.getClientRects().length)
      const modal = modals.at(-1)
      if (!modal) return
      // Ordinary clicks, dropdown portals and other page elements are not backdrop clicks.
      const outsideNative = modal instanceof HTMLDialogElement && target === modal && (() => { const rect = modal.getBoundingClientRect(); return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom })()
      if (target !== modal.parentElement && !outsideNative) return
      if (!modal.querySelector('form,input:not([readonly]),textarea:not([readonly]),[contenteditable="true"]')) return
      const save = modal.querySelector<HTMLButtonElement>('button[type="submit"], footer .ui-button--primary, .ui-drawer__footer .ui-button--primary, .ui-confirm-dialog__actions .ui-button--primary')
      if (!save || modal.getAttribute('aria-busy') === 'true') return
      const initial = baselines.get(modal)
      if (initial === undefined || initial === snapshot(modal)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      const next = { modal, target, save }
      pendingRef.current = next
      setPending(next)
    }
    document.addEventListener('pointerdown', markEdited, true)
    document.addEventListener('keydown', markEdited, true)
    document.addEventListener('mousedown', guard, true)
    return () => {
      observer.disconnect()
      document.removeEventListener('pointerdown', markEdited, true)
      document.removeEventListener('keydown', markEdited, true)
      document.removeEventListener('mousedown', guard, true)
    }
  }, [])

  useEffect(() => {
    if (!pending) return
    const prompt = promptRef.current
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const wasInert = pending.modal.inert
    pending.modal.inert = true
    prompt?.showModal()
    return () => { prompt?.close(); pending.modal.inert = wasInert; if (previous?.isConnected) previous.focus() }
  }, [pending])

  function finish(action: 'save' | 'discard' | 'stay') {
    const current = pendingRef.current
    if (!current) return
    promptRef.current?.close()
    current.modal.inert = false
    pendingRef.current = null
    setPending(null)
    // Wait for the prompt to unmount and return focus before acting on the original form.
    window.setTimeout(() => {
      if (!current.modal.isConnected) return
      if (action === 'save') current.save.click()
      if (action === 'discard') {
        replay.current = true
        try {
          if (current.modal instanceof HTMLDialogElement) current.modal.dispatchEvent(new Event('cancel', { cancelable: true }))
          else current.target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
        }
        finally { replay.current = false }
      }
    }, 0)
  }

  if (!pending) return null
  return createPortal(<dialog ref={promptRef} className="app-modal-template modal-backdrop-guard" aria-labelledby="unsaved-modal-title" aria-describedby="unsaved-modal-description" onCancel={event => { event.preventDefault(); finish('stay') }} onKeyDown={event => event.stopPropagation()}>
    <header><h2 id="unsaved-modal-title">{t('common.unsavedTitle')}</h2></header>
    <div className="modal-backdrop-guard__body"><p id="unsaved-modal-description">{t('common.unsavedDescription')}</p></div>
    <footer>
      <Button variant="secondary" onClick={() => finish('stay')}>{t('common.keepEditing')}</Button>
      <Button variant="secondary" onClick={() => finish('discard')}>{t('common.discardAndClose')}</Button>
      <Button disabled={pending.save.disabled} onClick={() => finish('save')}>{t('common.saveChanges')}</Button>
    </footer>
  </dialog>, document.body)
}
