import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { GlassFormDialog } from '@/components/ui/GlassFormDialog'
import { IconInfo } from '@/components/icons/Icons'
import { PaymentSuccessDialog } from './PaymentSuccessDialog'
import { money } from '../services/paymentDraft'
import { submitPayment, type PaymentIntent, type PaymentReceipt, type SubmissionResult } from '../services/paymentSubmission'
import type { PosCatalogContext } from '../services/posCatalogService'

type Props = {
  catalog: PosCatalogContext
  intent: PaymentIntent
  recovered: boolean
  stale: boolean
  onBack: () => void
  onClose: () => void
  onPaid: (receipt: PaymentReceipt) => void
  revision: string
  onTables: () => void
  onContinue?: () => void
}

export function PaymentSubmissionDialog({ catalog, intent, recovered, stale, onBack, onClose, onPaid, onTables, onContinue, revision }: Props) {
  const { t } = useTranslation()
  const [result, setResult] = useState<SubmissionResult | null>(recovered ? { status: 'unknown' } : null)
  const busy = useRef(false)
  const { request, methodNames, tableName } = intent
  const paid = result?.status === 'paid' ? result.receipt : null
  const rejected = result?.status === 'rejected'
  const blocked = result?.status === 'blocked' || result?.status === 'storage'
  const changed = !result && stale
  const received = request.tenders.reduce((sum, tender) => sum + Math.round(tender.receivedAmount * 100), 0)
  const total = Math.round(request.totalAmount * 100)
  const action = !result ? 'submit' : result.status === 'missing' ? 'retry' : 'lookup'

  async function confirm() {
    if (busy.current || changed || paid || blocked || rejected) return
    busy.current = true
    try {
      const next = await submitPayment(catalog, intent, action)
      setResult(next)
      if (next.status === 'paid') onPaid(next.receipt)
    } catch {
      setResult({ status: 'unknown' })
    } finally {
      busy.current = false
    }
  }

  const message = changed ? 'pos.checkoutChanged' : rejected ? 'pos.paymentRejected'
    : blocked ? 'pos.paymentBlocked' : result?.status === 'missing' ? 'pos.paymentMissing'
    : result?.status === 'unknown' ? 'pos.paymentUnknown' : null

  if (paid) return <PaymentSuccessDialog catalog={catalog} receipt={paid} tableId={request.tableId}
    onTables={onTables} onContinue={onContinue} revision={revision} />

  return <GlassFormDialog open className="checkout-review-dialog" title={t('pos.payReview') + ' · ' + tableName}
    cancelLabel={t(result ? 'pos.close' : 'pos.cancel')} onCancel={result ? onClose : onBack}
    hideConfirm={rejected || blocked || changed}
    confirmLabel={t(action === 'submit' ? 'pos.payConfirm' : action === 'retry' ? 'pos.paymentRetry' : 'pos.paymentLookup')}
    busyLabel={t('pos.paymentBusy')} onConfirm={confirm}
    warning={message ? t(message) : undefined}
    description={<div className="checkout-review">
      <div className="checkout-pay__line checkout-review__total">
        <div>{t('pos.checkoutDue')}<small>{t('pos.portionCount', { count: request.units.length })}</small></div>
        <strong>{money(total)}</strong></div>
      {request.tenders.map((part, index) => <div className="checkout-pay__line" key={index}>
        <span>{part.expectedMethodName ?? methodNames[index]}</span><b>{money(Math.round(part.receivedAmount * 100))}</b>
      </div>)}
      {request.zeroAmountReason && <span>{t('pos.payReason')} · {request.zeroAmountReason}</span>}
      {received > total && <div className="checkout-pay__line checkout-review__change"><span>{t('pos.payChange')}</span>
        <b>{money(received - total)}</b></div>}
      {!result && !changed && <div className="checkout-review__note">
        <IconInfo aria-hidden="true" />{t(total === 0 ? 'pos.paymentCheckZero' : 'pos.paymentCheckFunds')}
      </div>}
    </div>}
  />
}
