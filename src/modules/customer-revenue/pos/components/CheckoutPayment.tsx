import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { IconPencil } from '@/components/icons/Icons'
import { fetchPaymentMethods, type PaymentMethod } from '../services/paymentService'
import { autoFill, keyAmount, money, paymentPreview, quickCash, type DraftTender } from '../services/paymentDraft'
import type { PosCatalogContext } from '../services/posCatalogService'
import type { PaymentRequest } from '../services/paymentSubmission'
import './CheckoutPayment.css'

type Props = {
  catalog: PosCatalogContext
  initialMethods: PaymentMethod[] | null
  due: number
  count: number
  parts: DraftTender[]
  onChange: (parts: DraftTender[]) => void
  stale: boolean
  selectionKey: string
  previous?: PaymentRequest
  onReview: (parts: DraftTender[], reason: string) => void
}

export function CheckoutPayment({ catalog, initialMethods, due, count, parts, onChange, stale, selectionKey, onReview, previous }: Props) {
  const { t } = useTranslation()
  const [methods, setMethods] = useState<PaymentMethod[]>(initialMethods ?? [])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(initialMethods === null ? 'error' : 'ready')
  const [retry, setRetry] = useState(0)
  const last = previous?.tenders.at(-1)
  const [methodId, setMethodId] = useState(last?.paymentMethodId)
  const remaining = parts.reduce((amount, part) => amount - part.cents, due)
  const method = methods.find(item => item.id === methodId) ?? methods[0]

  useEffect(() => {
    if (!retry) return
    const controller = new AbortController()
    void fetchPaymentMethods(catalog, controller.signal).then(rows => {
      if (controller.signal.aborted) return
      setMethods(rows)
      setStatus('ready')
    }).catch(() => { if (!controller.signal.aborted) setStatus('error') })
    return () => controller.abort()
  }, [catalog, retry])

  return <aside className="checkout-pay" aria-label={t('pos.payMethods')}>
    {parts.length > 0 && <>
      <div className="checkout-pay__line"><span>{t('pos.payRemaining')}</span><strong>{money(remaining)}</strong></div>
      {parts.map((part, index) => <div className="checkout-pay__part" key={index}>
        <span>{part.method.name}</span><b>{money(part.cents)}</b>
        <button type="button" aria-label={t('pos.payRemove') + ' · ' + part.method.name + ' ' + money(part.cents)}
          onClick={() => onChange(parts.filter((_, i) => i !== index))}>×</button>
      </div>)}
    </>}
    {stale ? <span role="alert">{t('pos.payStale')}</span>
      : !count ? <span>{t('pos.paySelect')}</span>
      : !due ? <FreeCheckout key={selectionKey} initial={previous?.zeroAmountReason ?? ''} onReview={reason => onReview([], reason)} />
      : status === 'loading' ? <span role="status">{t('pos.payLoading')}</span>
      : !method ? <>
        <span role="alert">{t(status === 'error' ? 'pos.payFailed' : 'pos.payEmpty')}</span>
        <button type="button" onClick={() => { setStatus('loading'); setRetry(n => n + 1) }}>{t('pos.retry')}</button>
      </> : <>
        <b>{t(parts.length ? 'pos.payNext' : 'pos.payMethods')}</b>
        <div className="checkout-pay__methods">
          {methods.map(item => <button type="button" key={item.id} aria-pressed={method.id === item.id}
            onClick={() => setMethodId(item.id)}>{item.name}</button>)}
        </div>
        <PaymentAmount key={selectionKey + ':' + method.id + ':' + remaining} method={method} remaining={remaining} staged={parts.length}
          initial={last?.paymentMethodId === method.id && last.expectedMethodType === method.methodType
            && last.expectedMethodName === method.name ? last.receivedAmount : undefined}
          onReview={cents => onReview([...parts, { method, cents }], '')}
          onAdd={cents => onChange([...parts, { method, cents }])} />
      </>}
  </aside>
}

function FreeCheckout({ initial, onReview }: { initial: string; onReview: (reason: string) => void }) {
  const { t } = useTranslation()
  const [reason, setReason] = useState(initial)
  return <>
    <span>{t('pos.payFree')}</span>
    <label>{t('pos.payReason')}
      <input maxLength={255} required value={reason} onChange={event => setReason(event.target.value)} />
    </label>
    <button type="button" disabled={!reason.trim()} onClick={() => onReview(reason.trim())}>{t('pos.payReview')}</button>
  </>
}

function PaymentAmount({ method, remaining, staged, onAdd, onReview, initial }: {
  initial?: number
  method: PaymentMethod; remaining: number; staged: number; onAdd: (cents: number) => void
  onReview: (cents: number) => void
}) {
  const { t } = useTranslation()
  const cash = method.methodType === 'CASH'
  const compact = autoFill(method)
  const [expanded, setExpanded] = useState(!compact)
  const [raw, setRaw] = useState(initial?.toFixed(2) ?? (compact ? (remaining / 100).toFixed(2) : ''))
  const [replace, setReplace] = useState(compact || initial !== undefined)
  const preview = paymentPreview(remaining, raw, method, staged)
  function enter(key: string) {
    setRaw(current => keyAmount(current, key, replace))
    setReplace(false)
  }
  function fill(cents: number) {
    setRaw((cents / 100).toFixed(2))
    setReplace(true)
  }

  return <div className="checkout-pay__entry" onKeyDown={event => {
    if (event.ctrlKey || event.altKey || event.metaKey || !/^(\d|\.|Delete|Backspace)$/.test(event.key)) return
    event.preventDefault()
    setExpanded(true)
    enter(event.key)
  }}>
    <div className="checkout-pay__line">
      <span>{t(cash ? 'pos.payCash' : 'pos.payAmount')}</span>
      {expanded && <button type="button" className="checkout-pay__clear" onClick={() => enter('Delete')}>{t('pos.payClear')}</button>}
    </div>
    <button type="button" className="checkout-pay__amount" aria-expanded={expanded}
      onClick={() => { setExpanded(!compact || !expanded); setReplace(true) }}>
      <span>RM</span><strong>{expanded && raw ? raw : (preview.cents / 100).toFixed(2)}</strong>
      {compact && (expanded ? t('pos.payHide') : <IconPencil aria-hidden="true" />)}
    </button>
    {cash && <div className="checkout-pay__quick">
      <button type="button" onClick={() => fill(remaining)}>{t('pos.payExact')}</button>
      {quickCash(remaining).map(value => <button type="button" key={value} onClick={() => fill(value)}>RM {value / 100}</button>)}
    </div>}
    {expanded && <div className="checkout-pay__pad">
      {['1','2','3','4','5','6','7','8','9','.','0','Backspace'].map(key =>
        <button type="button" key={key} aria-label={key === 'Backspace' ? t('pos.payErase') : undefined}
          onClick={() => enter(key)}>{key === 'Backspace' ? '⌫' : key}</button>)}
    </div>}
    {preview.excess || preview.limit ? <span role="alert">{t(preview.limit ? 'pos.payLimit' : 'pos.payExcess')}</span>
      : <div className="checkout-pay__line" role="status">
        <span>{t(preview.left ? 'pos.payRemaining' : cash ? 'pos.payChange' : 'pos.payAmount')}</span>
        <b>{money(preview.left || (cash ? preview.change : preview.cents))}</b>
      </div>}
    {preview.partial ? <button type="button" className="checkout-pay__action" disabled={!preview.valid}
      onClick={() => { if (preview.valid) onAdd(preview.cents) }}>
      {t('pos.payAdd', { method: method.name, amount: money(preview.cents) })}
    </button> : <button type="button" className="checkout-pay__action" disabled={!preview.valid}
      onClick={() => { if (preview.valid) onReview(preview.cents) }}>{t('pos.payReview')} · {money(remaining)}</button>}
  </div>
}
