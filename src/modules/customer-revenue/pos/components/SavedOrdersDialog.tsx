import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { SavedOrder } from '../services/orderService'
import './SavedOrdersDialog.css'

export function SavedOrdersDialog({ tableName, orders, onClose, inline = false }: {
  tableName: string; orders: SavedOrder[]; onClose: () => void; inline?: boolean
}) {
  const { t, i18n } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const money = (amount: number) => `RM ${(amount / 100).toFixed(2)}`
  const total = orders.reduce((sum, order) => sum + order.units.reduce((value, unit) => value + Math.round(unit.price * 100), 0), 0)
  useEffect(() => {
    if (inline) return
    const previous = document.activeElement as HTMLElement | null
    const element = dialog.current
    element?.showModal()
    return () => { element?.close(); previous?.focus() }
  }, [inline])

  const content = <>
    <header><div><h2 id="pos-saved-orders-title">{t('pos.savedOrders')}</h2><p>{tableName}</p></div>
      <button type="button" onClick={onClose} aria-label={inline ? t('pos.currentOrder') : t('pos.closeDialog')}>{inline ? t('pos.currentOrder') : '×'}</button>
    </header>
    <div className="pos-saved-orders__body waiter-demo__sent">
      {orders.length === 0 && <p>{t('pos.noSavedOrders')}</p>}
      {orders.map(order => <details key={order.id} open>
        <summary>#{order.number} · {new Date(order.createdAt).toLocaleTimeString(i18n.resolvedLanguage, { hour: '2-digit', minute: '2-digit' })}</summary>
        <ul className="waiter-demo__saved-units">{order.units.map(unit => <li key={unit.id}>
          <div><strong>{unit.name}</strong><small>#{unit.number} · {t('pos.unitUnpaid')}</small>
            {unit.options.map(option => <small key={option.classId + ':' + option.optionId}>{option.className}: {option.name}</small>)}
          </div>
          <strong>{money(Math.round(unit.price * 100))}</strong>
        </li>)}</ul>
        {order.note && <p>{order.note}</p>}
      </details>)}
    </div>
    <footer><span>{t('pos.savedOrderTotal')}</span><strong>{money(total)}</strong></footer>
  </>
  return inline ? <section id="waiter-saved-orders" className="pos-saved-orders pos-saved-orders--inline" aria-labelledby="pos-saved-orders-title">{content}</section>
    : <dialog ref={dialog} id="waiter-saved-orders" className="pos-saved-orders" aria-labelledby="pos-saved-orders-title" onCancel={event => { event.preventDefault(); onClose() }}>{content}</dialog>
}
