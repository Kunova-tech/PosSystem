import { apiRequest } from '@/services/httpClient'
import { posOwnerPath, type PosCatalogContext } from './posCatalogService'
import type { PaymentReceipt } from './paymentSubmission'

export type HistoryEntry = Pick<PaymentReceipt, 'paymentId' | 'receiptNumber' | 'tableName' | 'paidAt'
  | 'cashierName' | 'tenders' | 'totalAmount'> & { matchedAmount: number }
export type HistoryPage = { items: HistoryEntry[]; totalCount: number; totalAmount: number; page: number; size: number; timeZone?: string }
export type HistoryFilters = { keyword: string; from: string; to: string; method: string; page: number }
export const cents = (value: number) => Math.round(value * 100)

export function groupTenders(parts: HistoryEntry['tenders']) {
  const groups = new Map<number, { id: number; name: string; count: number; applied: number; received: number }>()
  for (const part of parts) {
    const group = groups.get(part.paymentMethodId) ?? { id: part.paymentMethodId, name: part.methodName, count: 0, applied: 0, received: 0 }
    group.count++
    group.applied += cents(part.appliedAmount)
    group.received += cents(part.receivedAmount)
    groups.set(part.paymentMethodId, group)
  }
  return [...groups.values()]
}

function validAmount(value: number) {
  return Number.isFinite(value) && value >= 0 && Number.isSafeInteger(cents(value)) && cents(value) / 100 === value
}

function validEntry(item: HistoryEntry, method: string) {
  if (!item?.paymentId || !item.receiptNumber || !Number.isFinite(Date.parse(item.paidAt))
    || !validAmount(item.totalAmount) || !validAmount(item.matchedAmount) || !Array.isArray(item.tenders)) return false
  const groups = new Set<number>()
  let total = 0
  let matched = 0
  for (const [index, part] of item.tenders.entries()) {
    if (!part || !Number.isSafeInteger(part.paymentMethodId) || part.paymentMethodId <= 0
      || !validAmount(part.appliedAmount) || !part.appliedAmount || !validAmount(part.receivedAmount)
      || part.receivedAmount < part.appliedAmount
      || (part.receivedAmount > part.appliedAmount && (part.methodType !== 'CASH' || index !== item.tenders.length - 1))) return false
    groups.add(part.paymentMethodId)
    total += cents(part.appliedAmount)
    if (String(part.paymentMethodId) === method) matched += cents(part.appliedAmount)
  }
  if (total !== cents(item.totalAmount)) return false
  if (method === 'FREE' && total !== 0) return false
  if (method === 'MIXED' && groups.size < 2) return false
  if (method && method !== 'FREE' && method !== 'MIXED') return matched > 0 && matched === cents(item.matchedAmount)
  return item.totalAmount === item.matchedAmount
}

export function availableHistoryPage({ page, size, totalCount }: HistoryPage) {
  return Math.min(page, Math.max(1, Math.ceil(totalCount / size)))
}

export async function fetchHistory(catalog: PosCatalogContext, filters: HistoryFilters, signal: AbortSignal) {
  const { keyword, from, to, method, page } = filters
  const params = new URLSearchParams({ page: String(page), size: '5' })
  if (keyword.trim()) params.set('keyword', keyword.trim())
  if (from) params.set('dateFrom', from)
  if (to) params.set('dateTo', to)
  const kind = method === 'FREE' || method === 'MIXED'
  if (method) params.set(kind ? 'kind' : 'paymentMethodId', method)
  const result = await apiRequest<HistoryPage>(posOwnerPath(catalog) + '/payments?' + params, { signal, cache: 'no-store' })
  if (result?.page !== page || !Number.isSafeInteger(page) || page < 1 || result.size !== 5 || !Array.isArray(result.items)
    || !Number.isSafeInteger(result.totalCount) || result.totalCount < 0 || !validAmount(result.totalAmount)
    || result.items.length > Math.min(result.size, Math.max(0, result.totalCount - (page - 1) * result.size))
    || result.items.some(item => !validEntry(item, method))
    || new Set(result.items.map(item => item.paymentId)).size !== result.items.length) throw new Error('Invalid payment history.')
  const subtotal = result.items.reduce((sum, item) => sum + cents(item.matchedAmount), 0)
  if (subtotal > cents(result.totalAmount) || (result.totalCount === result.items.length && subtotal !== cents(result.totalAmount))
    || (method === 'FREE' && result.totalAmount !== 0)) throw new Error('Invalid payment history.')
  return result
}

export async function fetchHistoryReceipt(catalog: PosCatalogContext, item: HistoryEntry, signal: AbortSignal) {
  const receipt = await apiRequest<PaymentReceipt>(posOwnerPath(catalog) + '/payments/' + encodeURIComponent(item.paymentId),
    { signal, cache: 'no-store' })
  if (receipt?.paymentId !== item.paymentId || receipt.receiptNumber !== item.receiptNumber
    || receipt.totalAmount !== item.totalAmount || !Array.isArray(receipt.tenders) || !Array.isArray(receipt.units)
    || !validEntry({ ...receipt, matchedAmount: receipt.totalAmount }, '')
    || !validAmount(receipt.receivedAmount) || !validAmount(receipt.changeAmount)
    || receipt.tenders.reduce((sum, part) => sum + cents(part.receivedAmount), 0) !== cents(receipt.receivedAmount)
    || cents(receipt.receivedAmount) - cents(receipt.totalAmount) !== cents(receipt.changeAmount)
    || !receipt.units.length || receipt.units.some(unit => !Array.isArray(unit.options) || !validAmount(unit.price))
    || receipt.units.reduce((sum, unit) => sum + cents(unit.price), 0) !== cents(item.totalAmount)) {
    throw new Error('Unexpected payment receipt.')
  }
  return receipt
}
