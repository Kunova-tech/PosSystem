import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { groupOrderUnits } from '../services/orderHistory'
import { money } from '../services/paymentDraft'
import { paymentClock } from '../services/paymentTime'
import { openCheckout, type Checkout } from '../services/paymentService'
import type { PaymentReceipt } from '../services/paymentSubmission'
import type { PosCatalogContext } from '../services/posCatalogService'
import './PaymentSuccessDialog.css'

type Props = {
  catalog: PosCatalogContext
  receipt: PaymentReceipt
  tableId: number
  revision: string
  onTables: () => void
  onContinue?: () => void
}

const amount = (value: number) => money(Math.round(value * 100))

export function PaymentSuccessDialog({ catalog, receipt, tableId, onTables, onContinue, revision }: Props) {
  const [snapshot, setSnapshot] = useState<{ revision: string; balance: Checkout | 'error' } | null>(null)
  const balance = snapshot?.revision === revision ? snapshot.balance : null
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void openCheckout(catalog, tableId, controller.signal).then(next => {
      if (!controller.signal.aborted) setSnapshot({ revision, balance: next })
    }).catch(() => { if (!controller.signal.aborted) setSnapshot({ revision, balance: 'error' }) })
    return () => controller.abort()
  }, [catalog, tableId, reload, revision])

  return <PaymentResult receipt={receipt} balance={balance} onTables={onTables} onContinue={onContinue}
    onRetry={() => { setSnapshot(null); setReload(n => n + 1) }} />
}

type ResultProps = Pick<Props, 'receipt' | 'onTables' | 'onContinue'> & {
  balance: Checkout | 'error' | null
  onRetry: () => void
}

export function PaymentResult({ receipt, balance, onTables, onContinue, onRetry }: ResultProps) {
  const { t } = useTranslation()
  const [showReceipt, setShowReceipt] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const backButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    return () => node?.close()
  }, [])
  useEffect(() => {
    if (dialog.current) dialog.current.scrollTop = 0
    backButton.current?.focus({ preventScroll: true })
  }, [showReceipt])

  const change = receipt.changeAmount > 0
  const cash = receipt.tenders.some(part => part.methodType === 'CASH')
  const free = receipt.totalAmount === 0
  const time = paymentClock(receipt.timeZone).timestamp(receipt.paidAt)
  const remaining = balance && balance !== 'error' && balance.sessionId === receipt.sessionId && balance.units.length > 0
    ? balance : null
  const nextVisit = balance && balance !== 'error' && balance.sessionId && balance.sessionId !== receipt.sessionId
  const title = t(free ? 'pos.freeComplete' : 'pos.paymentSaved')
  const goBack = () => showReceipt ? setShowReceipt(false) : onTables()
  const portions = t('pos.portionCount', { count: receipt.units.length })
  const canContinue = remaining && onContinue

  return <dialog ref={dialog} className="pos-result" data-slip={showReceipt}
    aria-label={showReceipt ? t('pos.receiptTitle') : title}
    onCancel={event => { event.preventDefault(); goBack() }}>
    {showReceipt ? <div className="slip-wrap">
      <button type="button" ref={backButton} className="ghost" onClick={goBack}><Glyph name="back" />{t('pos.backToResult')}</button>
      <SalesReceipt receipt={receipt} time={time} />
    </div> : <div className="result">
      <div className="spread sub"><span>{receipt.receiptNumber}</span><time dateTime={receipt.paidAt}>{time}</time></div>
      <div className="center" role="status">
        <div className="approved"><Glyph name="check" size={34} /></div>
        <h2>{title}</h2>
        <div className={'result-caption ' + (change ? 'mint' : 'lav')}>
          {t(change ? 'pos.giveChange' : free ? 'pos.payFree' : cash ? 'pos.paidExact' : 'pos.paidTotal')}
        </div>
        <div className={'result-value ' + (change ? 'mint' : '')}>
          <span>RM</span> {(change ? receipt.changeAmount : receipt.totalAmount).toFixed(2)}
        </div>
      </div>
      <div className="summary">
        <div className="spread sub"><span>{cash ? t('pos.checkoutDue') + ' · ' + portions : t('pos.resultItems')}</span>
          <b>{cash ? amount(receipt.totalAmount) : portions}</b></div>
        {receipt.tenders.map((part, index) => <div className="spread" key={index}>
          <span className="press"><Glyph name={methodGlyph[part.methodType]} />
            {part.methodType === 'CASH' ? t('pos.cashTaken', { method: part.methodName }) : part.methodName}</span>
          <b>{amount(part.receivedAmount)}</b>
        </div>)}
        {receipt.zeroAmountReason && <span>{receipt.zeroAmountReason}</span>}
      </div>
      <div className={'spread portion ' + (remaining ? 'lav' : balance && balance !== 'error' ? 'mint' : '')} role="status">
        <span>{receipt.tableName}{remaining && ' · ' + t('pos.unpaidCount', { count: remaining.units.length })}</span>
        {!balance ? t('pos.balanceLoading') : balance === 'error' ? <>
          <span>{t('pos.balanceUnknown')}</span>
          <button type="button" onClick={onRetry}>{t('pos.retry')}</button>
        </> : remaining ? <b>{amount(remaining.totalAmount)}</b> : <b>{t(nextVisit ? 'pos.visitChanged' : 'pos.tablePaid')}</b>}
      </div>
      <div className="result-links">
        <button type="button" ref={backButton} onClick={() => setShowReceipt(true)}><Glyph name="bill" />{t('pos.viewReceipt')}</button>
        {canContinue && <button type="button" onClick={onTables}><Glyph name="table" />{t('pos.backToTables')}</button>}
      </div>
      <button type="button" className="primary" onClick={canContinue || onTables}>
        {canContinue ? <>{t('pos.continueCheckout')}<Glyph name="right" /></> : t('pos.backToTables')}
      </button>
    </div>}
  </dialog>
}

type ReceiptProps = {
  receipt: PaymentReceipt
  time: string
  header?: string
  outletIndicator?: string
}

export function SalesReceipt({ receipt, time, header, outletIndicator }: ReceiptProps) {
  const { t } = useTranslation()
  const cash = receipt.tenders.filter(part => part.methodType === 'CASH')
  const received = cash.reduce((sum, part) => sum + Math.round(part.receivedAmount * 100), 0)
  const profile = receipt.profile
  const address = profile?.address?.trim() || receipt.outletAddress?.trim()
  const ssm = profile?.ssmRegistrationNo?.trim()
  const oldNo = profile?.oldRegistrationNo?.trim()
  const sst = profile?.sstRegistrationNo?.trim()
  const phone = profile?.phone?.trim()
  const email = profile?.email?.trim()
  const logo = profile?.logo?.trim()
  return <article className="paper" aria-label={t('pos.receiptTitle')}>
    <header className="center">
      {logo && /^data:image\/(png|jpeg);base64,/i.test(logo) &&
        <img className="slip-logo" src={logo} alt="" onError={event => { event.currentTarget.hidden = true }} />}
      {header?.trim() ? <div className="slip-header">{header}</div> : <h2>{receipt.merchantName}</h2>}
      {outletIndicator?.trim() && <div className="slip-outlet">{outletIndicator}</div>}
      {(ssm || oldNo || sst) && <div className="slip-profile">
        {ssm && <div>SSM: {ssm}{oldNo && oldNo !== ssm && ` (${oldNo})`}</div>}
        {!ssm && oldNo && <div>{t('pos.companyProfile.oldRegistrationNo')}: {oldNo}</div>}
        {sst && <div>SST: {sst}</div>}
      </div>}
      {(address || phone || email) && <div className="slip-profile">
        {address && <div>{address}</div>}
        {phone && <div>Tel: {phone}</div>}
        {email && <div>{email}</div>}
      </div>}
      <div className="slip-title">SALES RECEIPT</div>
    </header>
    <div className="spread"><strong>{receipt.tableName} · {t('pos.slipDineIn')}</strong>
      <span>{t('pos.receiptCashier')} · {receipt.cashierName}</span>
    </div>
    <div className="slip-meta rule">
      <div className="spread"><span>{t('pos.slipNumber')}</span><b>{receipt.receiptNumber}</b></div>
      <div className="spread"><span>{t('pos.slipTime')}</span><b>{time}</b></div>
    </div>
    <table className="slip-lines">
      <thead><tr><th scope="col">{t('pos.slipQty')}</th><th scope="col">{t('pos.item')}</th><th scope="col">RM</th></tr></thead>
      <tbody>
        {groupOrderUnits(receipt.units, 'receipt').map(({ unit, units }) => <tr key={unit.id}>
          <td>{units.length}</td>
          <td>{unit.name}{units.length > 1 && <span> @{unit.price.toFixed(2)}</span>}
            {unit.options.map(option => <div className="sub" key={option.classId + ':' + option.optionId}>{option.className}: {option.name}</div>)}
            {unit.remark && <div className="sub">{unit.remark}</div>}
          </td>
          <td>{(Math.round(unit.price * 100) * units.length / 100).toFixed(2)}</td>
        </tr>)}
      </tbody>
    </table>
    <div className="spread rule"><span>{t('pos.slipSubtotal')} ({t('pos.portionCount', { count: receipt.units.length })})</span>
      <span>{receipt.totalAmount.toFixed(2)}</span></div>
    <div className="spread slip-total"><span>{t('pos.slipTotal')}</span><b>{amount(receipt.totalAmount)}</b></div>
    <div className="smallstack">
      <div className="spread"><strong>{t('pos.slipPayment')}</strong>
        <span className="slip-paid">{t(receipt.totalAmount ? 'pos.slipPaid' : 'pos.freeComplete')}</span>
      </div>
      {receipt.tenders.map((part, index) => <div key={index} className="spread">
        <span>{part.methodName}</span>
        <b>{amount(part.appliedAmount)}</b>
      </div>)}
      {receipt.zeroAmountReason && <span>{receipt.zeroAmountReason}</span>}
      {!!cash.length && <div className="cash-summary">
        <div className="spread sub"><span>{t('pos.payCash')}</span><b>{money(received)}</b></div>
        <div className="spread change"><span>{t('pos.payChange')}</span><b>{amount(receipt.changeAmount)}</b></div>
      </div>}
    </div>
    <footer className="center rule">THANK YOU, PLEASE COME AGAIN<br />谢谢惠顾，欢迎再来</footer>
  </article>
}

export function PaymentMethodIcon({ type }: { type: keyof typeof methodGlyph }) {
  return <Glyph name={methodGlyph[type]} />
}

const methodGlyph = { CASH: 'cash', CARD: 'card', QR: 'qr', OTHER: 'other' } as const
const paths = {
  table: 'M3 5h18v5H3z M5 10v10m14-10v10M5 15h14',
  bill: 'M5 3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2z M9 9h6M9 13h6',
  cash: 'M2 5h20v14H2z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M5 9h1m12 6h1',
  card: 'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2M2 9h20M6 15h4',
  qr: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM21 14v3m-7 4h3m4 0h.1',
  other: 'M3 6h16v14H3zM3 6l14-3v3M15 11h6v5h-6z',
  check: 'M4 12l5 5L20 6',
  right: 'M4 12h16m-6-6 6 6-6 6',
  back: 'M20 12H4m6-6-6 6 6 6',
}

function Glyph({ name, size = 19 }: { name: keyof typeof paths; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>
}
