import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { GlassFormDialog } from '@/components/ui/GlassFormDialog'
import { loadCheckout, type Checkout, type PaymentMethod } from '../services/paymentService'
import { checkoutLimit, checkoutOrders, checkoutSummary, selectPortions } from '../services/checkoutSelection'
import type { PosCatalogContext } from '../services/posCatalogService'
import type { DiningTable } from '../services/tableService'
import { money, type DraftTender } from '../services/paymentDraft'
import { CheckoutPayment } from './CheckoutPayment'
import { preparePayment, type PaymentIntent } from '../services/paymentSubmission'
import './CheckoutDialog.css'

type Props = {
  catalog: PosCatalogContext
  table: DiningTable
  revision: string
  expectedSession?: string
  hasDraft: boolean
  onClose: () => void
  onReview: (intent: PaymentIntent) => void
  reviewing: boolean
}

export function CheckoutDialog({ catalog, table, revision, expectedSession, hasDraft, onClose, onReview, reviewing }: Props) {
  const { t } = useTranslation()
  const [snapshot, setSnapshot] = useState<{ checkout: Checkout; methods: PaymentMethod[] | null; revision: string } | null>(null)
  const [parts, setParts] = useState<DraftTender[]>([])
  const [previous, setPrevious] = useState<PaymentIntent>()
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const locked = parts.length > 0 || reviewing
  const stale = snapshot?.revision !== revision
  const checkout = !stale || locked ? snapshot?.checkout : null
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [changed, setChanged] = useState(false)
  const loaded = useRef(false)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const fetchRevision = locked ? snapshot?.revision : revision

  useEffect(() => {
    if (fetchRevision === undefined) return
    const controller = new AbortController()
    void loadCheckout(catalog, table.id, controller.signal, expectedSession).then(({ checkout: result, methods }) => {
      if (controller.signal.aborted) return
      setPrevious(undefined)
      const initial = !loaded.current && result.units.length <= checkoutLimit
      setSelected(new Set(initial ? result.units.map(unit => unit.id) : []))
      setChanged(loaded.current)
      loaded.current = true
      setFailed(false)
      setSnapshot({ checkout: result, methods, revision: fetchRevision })
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    })
    return () => controller.abort()
  }, [catalog, table.id, fetchRevision, reload, expectedSession])

  const orders = useMemo(() => checkoutOrders(checkout?.units ?? []), [checkout])
  const { portions, dueCents } = checkoutSummary(checkout?.units ?? [], selected)
  const count = portions.length
  const total = checkout?.units.length ?? 0
  const remaining = Math.round((checkout?.totalAmount ?? 0) * 100) - dueCents

  function choose(units: Checkout['units'], quantity: number) {
    setPrevious(undefined)
    setChanged(false)
    setSelected(current => selectPortions(current, units, quantity))
  }

  const newVisit = expectedSession && checkout?.sessionId && checkout.sessionId !== expectedSession
  const showPayment = !!checkout?.units.length && !failed && !newVisit
  const loading = !failed && !checkout
  return <GlassFormDialog open={!reviewing} className={showPayment || loading ? 'pos-checkout-dialog' : undefined}
    title={t('pos.checkout') + ' · ' + (checkout?.tableName ?? table.name)}
    cancelLabel={t(confirmDiscard ? 'pos.cancel' : 'pos.close')}
    onCancel={() => locked ? setConfirmDiscard(value => !value) : onClose()}
    warning={locked ? t(confirmDiscard ? 'pos.payDiscardPrompt' : 'pos.payLocked') : undefined}
    hideConfirm={!failed && !confirmDiscard} confirmLabel={t(confirmDiscard ? 'pos.payDiscard' : 'pos.retry')}
    onConfirm={() => {
      if (confirmDiscard) return onClose()
      setFailed(false)
      setReload(value => value + 1)
    }}
    description={<div className="pos-checkout-layout">
      <div className="pos-checkout">
      {failed ? <span role="alert">{t('pos.checkoutFailed')}</span>
        : !checkout ? <div className="pos-checkout__loading" role="status">{t('pos.checkoutLoading')}</div>
        : newVisit ? <span role="alert">{t('pos.visitChanged')}</span>
        : !checkout.units.length ? <span role="status">{t('pos.checkoutEmpty')}</span>
        : <>
          <div className="pos-checkout__total" role="status">
            <div>
              <span>{t('pos.checkoutDue')}</span>
              <strong>{money(dueCents)}</strong>
            </div>
            {count < total && <div>
              <small>{t('pos.checkoutRemaining')}</small>
              <b>{money(remaining)}</b>
            </div>}
          </div>
          {changed && <span role="alert">{t('pos.checkoutChanged')}</span>}
          <div className="pos-checkout__toolbar">
            <span>{t('pos.checkoutItems')} <small aria-live="polite">{t('pos.checkoutCount', { selected: count, total })}</small></span>
            <button type="button" disabled={locked || (!count && total > checkoutLimit)}
              onClick={() => choose(checkout.units, count === total || total > checkoutLimit ? 0 : total)}>
              {t(count === total || total > checkoutLimit ? 'pos.checkoutClear' : 'pos.selectAllPortions')}
            </button>
          </div>
          {total > checkoutLimit && <small>{t('pos.checkoutLimit', { limit: checkoutLimit })}</small>}
          <div className="pos-checkout__orders">
            {orders.map(order => <section key={order.id}>
              <h3>{t('pos.checkoutOrder', { number: order.number })}</h3>
              {order.groups.map(({ unit, units }) => {
                const quantity = units.filter(portion => selected.has(portion.id)).length
                const full = quantity === units.length
                const cents = Math.round(unit.price * 100)
                const detail = units.length > 1 ? t('pos.checkoutEach', { price: money(cents) }) : ''
                return <div className="pos-checkout__row" key={unit.id} data-selected={quantity > 0}>
                  <label>
                    <input type="checkbox" checked={full}
                      ref={input => { if (input) input.indeterminate = quantity > 0 && !full }}
                      disabled={locked || (!quantity && count === checkoutLimit)}
                      onChange={() => choose(units, quantity ? 0 : Math.min(units.length, checkoutLimit - count))} />
                    <span>
                      <b>{unit.name}</b>
                      {unit.options.map(option => <small key={option.classId + ':' + option.optionId}>
                        {option.className}: {option.name}
                      </small>)}
                      {unit.remark && <small>{unit.remark}</small>}
                      {detail && <small>{detail}</small>}
                    </span>
                  </label>
                  {units.length > 1 && <div className="pos-checkout__step">
                    <button type="button" disabled={locked || !quantity} aria-label={t('pos.decreaseQuantity') + ' · ' + unit.name}
                      onClick={() => choose(units, quantity - 1)}>−</button>
                    <span>{quantity} / {units.length}</span>
                    <button type="button" disabled={locked || full || count === checkoutLimit} aria-label={t('pos.increaseQuantity') + ' · ' + unit.name}
                      onClick={() => choose(units, quantity + 1)}>+</button>
                  </div>}
                  <b className="pos-checkout__price">{money(cents * (quantity || units.length))}</b>
                </div>
              })}
            </section>)}
          </div>
        </>}
      {hasDraft && <small>{t('pos.checkoutDraft')}</small>}
      </div>
      {loading && <div className="checkout-pay checkout-pay--loading" aria-hidden="true">
        <div /><div /><div />
      </div>}
      {showPayment && checkout && <CheckoutPayment selectionKey={portions.map(unit => unit.id).join(',')}
        initialMethods={snapshot?.methods ?? null}
        previous={previous?.request}
        onReview={(tenders, reason) => {
          const intent = preparePayment(checkout, portions, tenders, reason)
          setPrevious(intent)
          onReview(intent)
        }}
        catalog={catalog} due={dueCents} count={count} parts={parts} stale={stale}
        onChange={next => { setPrevious(undefined); setConfirmDiscard(false); setParts(next) }} />}
    </div>}
  />
}
