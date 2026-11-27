import { useEffect, useRef, useState } from 'react'
import { PriceSyncHistoryDialog } from './PriceSyncHistoryDialog'
import { PriceSyncBatchList } from './PriceSyncBatchList'
import { PriceSyncBatchChanges } from './PriceSyncBatchChanges'
import type { PriceSyncBatch } from '../services/modelPriceBatchService'

export function PriceSyncHistory({
  companyId,
  providers,
  onClose,
}: {
  companyId: string
  providers: { id: string; name: string }[]
  onClose: () => void
}) {
  const [selected, setSelected] = useState<PriceSyncBatch | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const listScroll = useRef<{dialog: HTMLDialogElement; top: number} | null>(null)

  useEffect(() => {
    if (!selected && returnFocus.current?.isConnected) {
      returnFocus.current.focus({preventScroll:true})
      if (listScroll.current) listScroll.current.dialog.scrollTop = listScroll.current.top
      returnFocus.current = null
    }
  }, [selected])

  return (
    <PriceSyncHistoryDialog onClose={onClose}>
      <div hidden={selected !== null}>
        <PriceSyncBatchList
          companyId={companyId}
          providers={providers}
          onSelect={batch => {
            returnFocus.current = document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null
            const dialog = returnFocus.current?.closest('dialog')
            if (dialog) { listScroll.current = {dialog,top:dialog.scrollTop}; dialog.scrollTop = 0 }
            setSelected(batch)
          }}
        />
      </div>

      {selected && (
        <PriceSyncBatchChanges
          key={`${companyId}:${selected.providerId}:${selected.id}`}
          companyId={companyId}
          providerName={
            providers.find(provider => provider.id === selected.providerId)
              ?.name ?? selected.providerId
          }
          batch={selected}
          onBack={() => setSelected(null)}
        />
      )}
    </PriceSyncHistoryDialog>
  )
}