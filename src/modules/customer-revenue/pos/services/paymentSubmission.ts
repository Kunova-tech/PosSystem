import { apiRequest, ApiError } from '@/services/httpClient'
import { runtimeCashierId } from '@/services/posRuntime'
import { posOwnerPath, type PosCatalogContext } from './posCatalogService'
import type { Checkout, CheckoutUnit, PaymentMethod } from './paymentService'
import type { DraftTender } from './paymentDraft'

type Tender = {
  paymentMethodId: number
  expectedMethodType: PaymentMethod['methodType']
  expectedMethodName: string
  appliedAmount: number
  receivedAmount: number
}

export type PaymentRequest = {
  requestKey: string
  tableId: number
  sessionId: string
  units: { id: string; version: number }[]
  totalAmount: number
  tenders: Tender[]
  zeroAmountReason: string | null
}

export type PaymentIntent = {
  request: PaymentRequest
  tableName: string
  methodNames: string[]
}

export type PaymentReceipt = {
  paymentId: string
  receiptNumber: string
  merchantName: string
  outletAddress?: string | null
  profile?: {
    address?: string | null
    phone?: string | null
    email?: string | null
    logo?: string | null
    ssmRegistrationNo?: string | null
    oldRegistrationNo?: string | null
    sstRegistrationNo?: string | null
  } | null
  cashierName: string
  tableName: string
  paidAt: string
  timeZone?: string
  zeroAmountReason: string | null
  sessionId: string
  totalAmount: number
  receivedAmount: number
  changeAmount: number
  units: CheckoutUnit[]
  tenders: (Omit<Tender, 'expectedMethodType' | 'expectedMethodName'> & { methodType: PaymentMethod['methodType']; methodName: string })[]
}

const cents = (amount: number) => Math.round(amount * 100)

export function preparePayment(checkout: Checkout, portions: CheckoutUnit[], parts: DraftTender[], reason: string): PaymentIntent {
  const ids = new Set(portions.map(unit => unit.id))
  const units = checkout.units.filter(unit => ids.has(unit.id))
  const total = units.reduce((sum, unit) => sum + cents(unit.price), 0)
  if (!checkout.sessionId || !units.length || units.length !== portions.length || units.length > 1000
    || parts.length > 50 || (total === 0 ? parts.length || !reason.trim() || reason.trim().length > 255 : reason.trim())) {
    throw new Error('Invalid checkout selection.')
  }
  let remaining = total
  const tenders = parts.map(({ method, cents: received }, index) => {
    const applied = Math.min(received, remaining)
    if (!Number.isSafeInteger(received) || applied <= 0 || !method.active || !method.name?.trim() || method.name.length > 100
      || (received > applied && (method.methodType !== 'CASH' || index !== parts.length - 1))) {
      throw new Error('Invalid tender.')
    }
    remaining -= applied
    return { paymentMethodId: method.id, expectedMethodType: method.methodType, expectedMethodName: method.name,
      appliedAmount: applied / 100, receivedAmount: received / 100 }
  })
  if (remaining) throw new Error('Incomplete payment.')
  return {
    tableName: checkout.tableName, methodNames: parts.map(part => part.method.name),
    request: { requestKey: crypto.randomUUID(), sessionId: checkout.sessionId, tableId: checkout.tableId,
      units: units.map(({ id, version }) => ({ id, version })), totalAmount: total / 100,
      tenders, zeroAmountReason: reason.trim() || null },
  }
}

function storageKey(catalog: PosCatalogContext) {
  const cashier = runtimeCashierId()
  return 'pos-pending-payment:' + posOwnerPath(catalog) + ':' + catalog.catalogId + (cashier ? ':' + cashier : '')
}

export function pendingPayment(catalog: PosCatalogContext): PaymentIntent | null {
  const raw = localStorage.getItem(storageKey(catalog))
  if (!raw) return null
  const intent: PaymentIntent = JSON.parse(raw)
  const request = intent?.request
  if (!request?.requestKey || !request.sessionId || !Number.isSafeInteger(request.tableId)
    || !Array.isArray(request.units) || !Array.isArray(request.tenders) || !Array.isArray(intent.methodNames)) {
    throw new Error('Unreadable payment draft.')
  }
  return intent
}

function verifyReceipt(receipt: PaymentReceipt, request: PaymentRequest) {
  const received = request.tenders.reduce((sum, tender) => sum + cents(tender.receivedAmount), 0)
  const ids = new Set(receipt?.units?.map(unit => unit.id))
  if (!receipt?.paymentId || !receipt.receiptNumber || receipt.sessionId !== request.sessionId
    || receipt.totalAmount !== request.totalAmount || cents(receipt.receivedAmount) !== received
    || cents(receipt.changeAmount) !== received - cents(request.totalAmount)
    || receipt.units.length !== request.units.length || request.units.some(unit => !ids.has(unit.id))
    || receipt.tenders.length !== request.tenders.length || request.tenders.some((part, i) => {
      const saved = receipt.tenders[i]
      return saved.paymentMethodId !== part.paymentMethodId || saved.methodType !== part.expectedMethodType
        || (part.expectedMethodName !== undefined && saved.methodName !== part.expectedMethodName)
        || saved.appliedAmount !== part.appliedAmount || saved.receivedAmount !== part.receivedAmount
    })) throw new Error('Unexpected payment receipt.')
  return receipt
}

export type SubmissionResult =
  | { status: 'paid'; receipt: PaymentReceipt }
  | { status: 'unknown' | 'missing' | 'rejected' | 'blocked' | 'storage' }

export async function submitPayment(catalog: PosCatalogContext, intent: PaymentIntent,
  action: 'submit' | 'lookup' | 'retry'): Promise<SubmissionResult> {
  const key = storageKey(catalog)
  const { request } = intent
  const path = posOwnerPath(catalog) + '/payments'
  try {
    const existing = pendingPayment(catalog)
    if (existing && JSON.stringify(existing) !== JSON.stringify(intent)) return { status: 'blocked' }
    if (action === 'submit') {
      if (existing) return { status: 'unknown' }
      localStorage.setItem(key, JSON.stringify(intent))
    }
    if (action === 'retry' && !existing) return { status: 'blocked' }
  } catch { return { status: 'storage' } }

  const clear = () => {
    if (storageKey(catalog) === key && pendingPayment(catalog)?.request.requestKey === request.requestKey) localStorage.removeItem(key)
  }
  const lookup = action === 'lookup'
  // Older drafts kept the cashier's labels separately. Never substitute names from a refreshed catalog.
  const payload = action === 'retry' && request.tenders.some(part => part.expectedMethodName === undefined)
    ? { ...request, tenders: request.tenders.map((part, i) => ({
      ...part, expectedMethodName: part.expectedMethodName ?? intent.methodNames[i],
    })) }
    : request
  try {
    const result = await apiRequest<PaymentReceipt>(lookup ? path + '/by-request/' + encodeURIComponent(request.requestKey) : path, {
      method: lookup ? 'GET' : 'POST', body: lookup ? undefined : payload, signal: AbortSignal.timeout(20000), cache: 'no-store',
    })
    const receipt = verifyReceipt(result, payload)
    clear()
    return { status: 'paid', receipt }
  } catch (error) {
    if (error instanceof ApiError) {
      if (lookup && error.status === 404) return { status: 'missing' }
      if (!lookup && (error.status === 400 || error.status === 409)) {
        clear()
        return { status: 'rejected' }
      }
    }
    return { status: 'unknown' }
  }
}
