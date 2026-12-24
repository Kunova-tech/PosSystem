import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ScrollArea } from '@/components/ui/ScrollArea'
import { IconTrash, IconPencil } from '@/components/icons/Icons'
import { ItemCustomizationDialog } from './ItemCustomizationDialog'
import { isOpenItemPricingConflict, type ItemResponse } from '../services/itemService'
import type { customizeItem } from '../services/itemCustomization'
import { DeleteDialog } from '@/components/ui/DeleteDialog'
import { SidebarSelect } from '@/components/navigation/SidebarSelect'
import { ApiError } from '@/services/httpClient'
import '@/components/ui/ModalTemplate.css'
import { fetchVoidReasons, addVoidReason as createVoidReason, fetchOrders, voidOrderUnit, voidSavedOrder, editSavedOrderUnit, orderUnitRequests, savedBasePrice, type SavedOrder, type SavedOrderUnit } from '../services/orderService'
import type { PosCatalogContext } from '../services/posCatalogService'
import './SavedOrdersDialog.css'

export function SavedOrdersDialog({ tableName, orders, onClose, inline = false, catalog, onOrdersChange, items }: {
  tableName: string; orders: SavedOrder[]; onClose: () => void; inline?: boolean
  catalog: PosCatalogContext; onOrdersChange: (orders: SavedOrder[]) => void
  items: ItemResponse[]
}) {
  const { t, i18n } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const busyRef = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pendingVoid, setPendingVoid] = useState<SavedOrderUnit | SavedOrder | null>(null)
  const [editingUnit, setEditingUnit] = useState<SavedOrderUnit | null>(null)
  const editingItem = items.find(item => item.id === editingUnit?.itemId)
  async function saveEdit(result: ReturnType<typeof customizeItem> & { name: string }, quantity: number, remark: string) {
    if (!editingUnit || !editingItem || busyRef.current) return
    busyRef.current = true; setBusy(true); setError('')
    try {
      const [item] = orderUnitRequests([{ ...result, source: editingItem, quantity: 1, remark }])
      onOrdersChange(await editSavedOrderUnit(catalog, editingUnit, item, quantity))
      setEditingUnit(null)
    } catch (failure) {
      setError(isOpenItemPricingConflict(failure) ? t('pos.openItemPricingChanged')
        : failure instanceof Error ? failure.message : t('pos.orderSaveFailed'))
    }
    finally { busyRef.current = false; setBusy(false) }
  }
  const [voidReason, setVoidReason] = useState('')
  const [customReasons, setCustomReasons] = useState<string[]>([])
  const [savingReason, setSavingReason] = useState(false)
  const reasonSavingRef = useRef(false)
  useEffect(() => {
    if (!pendingVoid) return
    const controller = new AbortController()
    fetchVoidReasons(catalog, controller.signal).then(rows => { if (!controller.signal.aborted) setCustomReasons(rows) })
      .catch(() => { if (!controller.signal.aborted) setError(t('pos.voidReasonLoadFailed')) })
    return () => controller.abort()
  }, [catalog, !!pendingVoid, t])
  const [addingReason, setAddingReason] = useState(false)
  const [newReason, setNewReason] = useState('')
  const reasons = [...new Set([t('pos.voidReasonWrongItem'), t('pos.voidReasonCancelled'), t('pos.voidReasonUnavailable'), t('pos.voidReasonDuplicate'), ...customReasons])]
  async function addReason() {
    const reason = newReason.trim()
    if (!reason || reason.length > 500 || reasonSavingRef.current) return
    reasonSavingRef.current = true; setSavingReason(true); setError('')
    try {
      const saved = await createVoidReason(catalog, reason)
      setCustomReasons(current => [...new Set([...current, saved.reason])])
      setVoidReason(saved.reason); setNewReason(''); setAddingReason(false)
    } catch { setError(t('pos.voidReasonSaveFailed')) }
    finally { reasonSavingRef.current = false; setSavingReason(false) }
  }
  async function voidPortion(unit: SavedOrderUnit | SavedOrder) {
    if (busyRef.current || !voidReason.trim()) return
    busyRef.current = true; setBusy(true); setError('')
    try { onOrdersChange(await ('units' in unit ? voidSavedOrder(catalog, unit, voidReason.trim()) : voidOrderUnit(catalog, unit, voidReason.trim()))); setPendingVoid(null) }
    catch (failure) {
      setError(failure instanceof ApiError && failure.status === 404 ? t('pos.voidApiUnavailable') : failure instanceof Error ? failure.message : t('pos.voidFailed'))
      try { onOrdersChange(await fetchOrders(catalog)) } catch { /* Keep visible data and error for retry. */ }
    } finally { busyRef.current = false; setBusy(false) }
  }
  const money = (amount: number) => `RM ${(amount / 100).toFixed(2)}`
  const total = orders.reduce((sum, order) => sum + order.units.reduce((value, unit) => value + Math.round(unit.price * 100), 0), 0)
  useEffect(() => {
    if (inline) return
    const previous = document.activeElement as HTMLElement | null
    const element = dialog.current
    if (!pendingVoid && !editingUnit) element?.showModal()
    return () => { element?.close(); previous?.focus() }
  }, [inline, !!pendingVoid, !!editingUnit])

  const content = <>
    <header><div><h2 id="pos-saved-orders-title">{t('pos.savedOrders')}</h2><p>{tableName}</p></div>
      <button type="button" onClick={onClose} aria-label={inline ? t('pos.currentOrder') : t('pos.closeDialog')}>{inline ? t('pos.currentOrder') : '×'}</button>
    </header>
    <ScrollArea className="pos-saved-orders__body waiter-demo__sent" role="region" aria-label={t('pos.savedOrders')}>
      {error && <p role="alert">{error}</p>}
      {orders.length === 0 && <p>{t('pos.noSavedOrders')}</p>}
      {orders.map(order => <details key={order.id} open>
        <summary>#{order.number} · {new Date(order.createdAt).toLocaleTimeString(i18n.resolvedLanguage, { hour: '2-digit', minute: '2-digit' })}<button type="button" className="pos-saved-orders__void-order" aria-label={t('pos.voidWholeOrder')} title={t('pos.voidWholeOrder')} disabled={busy} onClick={event => { event.preventDefault(); event.stopPropagation(); setError(''); setVoidReason(''); setAddingReason(false); setPendingVoid(order) }}><IconTrash /></button></summary>
        <ul className="waiter-demo__saved-units">{order.units.map(unit => <li key={unit.id}>
          <div><strong>{unit.name}</strong><small>#{unit.number} · {t('pos.unitUnpaid')}</small>
            {unit.remark && <small className="pos-saved-orders__remark">{t('pos.foodRemark')}: {unit.remark}</small>}
            {unit.options.length > 0 && <div className="pos-saved-orders__options">{unit.options.map(option => <small key={option.classId + ':' + option.optionId}><span>{option.className}</span>: {option.name}{option.pricingMode === 'ADDITIONAL_PRICE' && option.price > 0 ? ' (+' + money(Math.round(option.price * 100)) + ')' : ''}</small>)}</div>}
          </div>
          <div className="pos-saved-orders__unit-actions"><strong>{money(Math.round(unit.price * 100))}</strong><button type="button" aria-label={t('pos.editOrderLine', { name: unit.name })} title={t('pos.editOrderLine', { name: unit.name })} disabled={busy || unit.paymentStatus !== 'UNPAID' || !items.some(item => item.id === unit.itemId && item.status === 'ACTIVE')} onClick={() => { setError(''); setEditingUnit(unit) }}><IconPencil /></button><button type="button" aria-label={t('pos.voidPortion')} title={t('pos.voidPortion')} disabled={busy || unit.paymentStatus !== 'UNPAID'} onClick={() => { setError(''); setVoidReason(''); setPendingVoid(unit) }}><IconTrash /></button></div>
        </li>)}</ul>
        {order.note && <p>{order.note}</p>}
      </details>)}
    </ScrollArea>
    <footer><span>{t('pos.savedOrderTotal')}</span><strong>{money(total)}</strong></footer>
  </>
  return <>
    {editingUnit && editingItem && <ItemCustomizationDialog key={editingUnit.id} item={editingItem} items={items} catalog={catalog} editing busy={busy} saveError={error}
      initialQuantity={1} initialRemark={editingUnit.remark ?? ''}
      initialName={editingUnit.name} initialBasePrice={editingItem.openItem ? savedBasePrice(editingUnit) : undefined}
      initialSelection={editingUnit.options.reduce<Record<number, number[]>>((selection, option) => { (selection[option.classId] ??= []).push(option.optionId); return selection }, {})}
      onClose={() => { if (!busyRef.current) { setEditingUnit(null); setError('') } }} onAdd={saveEdit} />}
    {inline ? <section id="waiter-saved-orders" className="pos-saved-orders pos-saved-orders--inline" aria-labelledby="pos-saved-orders-title">{content}</section>
      : <dialog ref={dialog} id="waiter-saved-orders" className="pos-saved-orders" aria-labelledby="pos-saved-orders-title" onCancel={event => { event.preventDefault(); onClose() }}>{content}</dialog>}
    <DeleteDialog className="pos-void-dialog" expanded open={!!pendingVoid} title={t(pendingVoid && 'units' in pendingVoid ? 'pos.voidWholeOrder' : 'pos.voidPortion')} description={<>
      <p>{pendingVoid ? 'units' in pendingVoid ? t('pos.confirmVoidWholeOrder', { number: pendingVoid.number, count: pendingVoid.units.length }) : t('pos.confirmVoidPortion', { name: pendingVoid.name, number: pendingVoid.number }) : ''}</p>
      <div className="pos-void-dialog__reason">
        <div className="pos-void-dialog__reason-picker"><SidebarSelect menuPortal menuMaxHeight={260} className="pos-void-reason-select" label={t('pos.voidReason')} value={voidReason} disabled={busy} onChange={setVoidReason} options={[{ value: '', label: t('pos.selectVoidReason') }, ...reasons.map(reason => ({ value: reason, label: reason }))]} />
          <button type="button" className="pos-void-dialog__add" disabled={busy} aria-label={t('pos.addVoidReason')} title={t('pos.addVoidReason')} aria-expanded={addingReason} onClick={() => { setAddingReason(open => !open); setNewReason('') }}>+</button></div>
        {addingReason && <div className="pos-void-dialog__new-reason"><input autoFocus aria-label={t('pos.newVoidReason')} placeholder={t('pos.newVoidReason')} maxLength={500} value={newReason} disabled={busy} onChange={event => setNewReason(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addReason() } }} /><button type="button" className="pos-void-dialog__add" disabled={busy || savingReason || !newReason.trim()} onClick={addReason}>{t('pos.addVoidReason')}</button></div>}
      </div>
    </>}
      confirmLabel={t('pos.voidPortion')} cancelLabel={t('pos.cancel')} busyLabel={t('pos.voidPortion')} busy={busy || savingReason} error={error} confirmDisabled={!voidReason.trim()}
      onCancel={() => { if (!busyRef.current) { setPendingVoid(null); setError('') } }} onConfirm={() => pendingVoid ? voidPortion(pendingVoid) : undefined} />
  </>
}
