import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SelectField } from '@/components/ui/SelectField'
import { fetchOrders, transferOrderUnits, type SavedOrder } from '../services/orderService'
import type { DiningTable } from '../services/tableService'
import type { PosCatalogContext } from '../services/posCatalogService'
import './TableTransferDialog.css'

export function TableTransferDialog({ catalog, source, tables, wholeTable, onOrdersChange, onClose }: {
  catalog: PosCatalogContext; source: DiningTable; tables: DiningTable[]; wholeTable: boolean
  onOrdersChange: (orders: SavedOrder[]) => void; onClose: () => void
}) {
  const { t } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const busyRef = useRef(false)
  const [orders, setOrders] = useState<SavedOrder[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [target, setTarget] = useState('')
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [review, setReview] = useState(false)
  const onOrders = useRef(onOrdersChange)
  onOrders.current = onOrdersChange
  const units = orders.flatMap(order => order.units.filter(unit => unit.tableId === source.id && unit.paymentStatus === 'UNPAID').map(unit => ({ ...unit, orderNumber: order.number })))
  const chosen = wholeTable ? units : units.filter(unit => selected.includes(unit.id))
  const destinations = tables.filter(table => table.id !== source.id && table.status === 'ACTIVE')
  const validTarget = destinations.find(table => String(table.id) === target)
  const total = chosen.reduce((sum, unit) => sum + Math.round(unit.price * 100), 0)
  const money = (value: number) => `RM ${(value / 100).toFixed(2)}`
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const returnFocus = previous?.closest('details')?.querySelector('summary') ?? previous
    const element = dialog.current
    element?.showModal()
    return () => { element?.close(); returnFocus?.focus() }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setFailed(false)
    void fetchOrders(catalog, controller.signal).then(rows => {
      if (!controller.signal.aborted) { setOrders(rows); onOrders.current(rows); setSelected([]); setReview(false) }
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [catalog, source.id, revision])

  async function confirm() {
    if (busyRef.current || !validTarget || !chosen.length || chosen.length > 500) return
    busyRef.current = true; setBusy(true); setError('')
    try {
      onOrders.current(await transferOrderUnits(catalog, chosen, validTarget.id, wholeTable))
      onClose()
    } catch {
      setError(t('pos.transferFailed'))
      setRevision(value => value + 1)
    } finally { busyRef.current = false; setBusy(false) }
  }
  return <dialog ref={dialog} className="pos-table-transfer" aria-labelledby="pos-table-transfer-title" onCancel={event => { event.preventDefault(); if (!busyRef.current) onClose() }}>
    <header><div><h2 id="pos-table-transfer-title">{t(wholeTable ? 'pos.transferWholeTable' : 'pos.transferPortions')}</h2><p>{source.name}{validTarget && <> → {validTarget.name}</>}</p></div>
      <button type="button" disabled={busy} onClick={onClose} aria-label={t('pos.closeDialog')}>×</button></header>
    <div className="pos-table-transfer__body">
      {loading && <p role="status">{t('pos.loadingOrders')}</p>}
      {failed && <p role="alert">{t('pos.ordersLoadFailed')} <button type="button" onClick={() => setRevision(value => value + 1)}>{t('pos.retry')}</button></p>}
      {error && <p role="alert">{error}</p>}
      {!loading && !failed && <>
        <div className="pos-table-transfer__destination">
          <label htmlFor="pos-transfer-target">{t('pos.targetTable')}</label>
          <SelectField id="pos-transfer-target" label={t('pos.targetTable')} value={target}
            disabled={busy || review} onChange={setTarget}
            options={[{ value: '', label: t('pos.chooseTargetTable') }, ...destinations.map(table => ({
              value: String(table.id), label: `${table.name} · ${table.seats} ${t('pos.seats')}`,
            }))]} />
        </div>
        {destinations.length === 0 && <p>{t('pos.noTransferTables')}</p>}
        {wholeTable && <p>{t('pos.transferWholeHint')}</p>}
        {review && <p className="pos-table-transfer__review">{t('pos.transferReview', { from: source.name, to: validTarget?.name, count: chosen.length })}</p>}
        {!wholeTable && units.length > 0 && <label className="pos-table-transfer__select-all">
          <input type="checkbox" checked={chosen.length === units.length}
            ref={element => { if (element) element.indeterminate = chosen.length > 0 && chosen.length < units.length }}
            disabled={busy || review}
            onChange={event => setSelected(event.target.checked ? units.map(unit => unit.id) : [])} />
          <span>{t('pos.selectAllPortions')}</span>
        </label>}
        {units.length === 0 ? <p>{t('pos.noTransferPortions')}</p> : <div className="pos-table-transfer__units">{(review ? chosen : units).map(unit => <label key={unit.id} data-selected={wholeTable || selected.includes(unit.id)}>
          <input type="checkbox" checked={wholeTable || selected.includes(unit.id)} disabled={busy || review || wholeTable} onChange={event => setSelected(current => event.target.checked ? [...current, unit.id] : current.filter(id => id !== unit.id))} />
          <span><strong>{unit.name}</strong><small>{t('pos.transferUnitRef', { order: unit.orderNumber, unit: unit.number })}</small>{unit.options.map(option => <small key={option.classId + ':' + option.optionId}>{option.className}: {option.name}</small>)}</span><strong>{money(Math.round(unit.price * 100))}</strong>
        </label>)}</div>}
        {chosen.length > 500 && <p role="alert">{t('pos.transferLimit')}</p>}
      </>}
    </div>
    <footer><div><strong>{money(total)}</strong><small>{t('pos.transferSelected', { count: chosen.length })}</small></div>
      {review && <button type="button" disabled={busy} onClick={() => setReview(false)}>{t('pos.transferBack')}</button>}
      <button type="button" disabled={loading || failed || busy || !chosen.length || chosen.length > 500 || !validTarget} onClick={() => review ? void confirm() : setReview(true)}>{t(busy ? 'pos.transferring' : review ? 'pos.confirmTransfer' : 'pos.reviewTransfer')}</button>
    </footer>
  </dialog>
}
