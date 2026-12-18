import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/Button'
import { IconX } from '@/components/icons/Icons'
import './PriceSyncHistoryDialog.css'

export function PriceSyncHistoryDialog({
  children,
  onClose,
}: {
  children: ReactNode
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    const previousFocus = document.activeElement

    dialog.showModal()
    closeRef.current?.focus()

    return () => {
      if (dialog.open) dialog.close()

      if (
        previousFocus instanceof HTMLElement &&
        previousFocus.isConnected
      ) {
        previousFocus.focus()
      }
    }
  }, [])

  return createPortal(
    <dialog
      ref={dialogRef}
      className="ai-price-sync-dialog app-modal-template"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={event => {
        event.preventDefault()
        onClose()
      }}
    >
      <header className="ai-price-sync-dialog-header">
        <div>
          <h2 id={titleId}>Price sync history <span className="ai-price-sync-history-note" title="Catalog history does not recalculate historical usage costs." aria-label="Catalog history does not recalculate historical usage costs." tabIndex={0}>ⓘ</span></h2>
          <p id={descriptionId}>
            Review synchronization batches and recorded catalog changes.
          </p>
        </div>

        <Button
          ref={closeRef}
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Close price sync history"
          onClick={onClose}
        >
          <IconX aria-hidden="true" />
        </Button>
      </header>

      <div className="ai-price-sync-dialog-body">
        {children}
      </div>


    </dialog>,
    document.body,
  )
}