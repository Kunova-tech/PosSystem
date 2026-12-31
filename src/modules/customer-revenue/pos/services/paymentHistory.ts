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

export async function fetchHistory(catalog: PosCatalogContext, filters: HistoryFilters, signal: AbortSignal) {
  const { keyword, from, to, method, page } = filters
  const params = new URLSearchParams({ page: String(page), size: '5' })
  if (keyword.trim()) params.set('keyword', keyword.trim())
  if (from) params.set('dateFrom', from)
  if (to) params.set('dateTo', to)
  const kind = method === 'FREE' || method === 'MIXED'
  if (method) params.set(kind ? 'kind' : 'paymentMethodId', method)
  const result = await apiRequest<HistoryPage>(posOwnerPath(catalog) + '/payments?' + params, { signal, cache: 'no-store' })
  if (result?.page !== page || result.size !== 5 || !Array.isArray(result.items)
    || !Number.isSafeInteger(result.totalCount) || !Number.isFinite(result.totalAmount)
    || result.items.some(item => !item.paymentId || !Array.isArray(item.tenders)
      || !Number.isFinite(item.totalAmount) || !Number.isFinite(item.matchedAmount)
      || (method === 'FREE' && item.totalAmount !== 0)
      || (method === 'MIXED' && groupTenders(item.tenders).length < 2))) throw new Error('Invalid payment history.')
  return result
}

export async function fetchHistoryReceipt(catalog: PosCatalogContext, item: HistoryEntry, signal: AbortSignal) {
  const receipt = await apiRequest<PaymentReceipt>(posOwnerPath(catalog) + '/payments/' + encodeURIComponent(item.paymentId),
    { signal, cache: 'no-store' })
  if (receipt?.paymentId !== item.paymentId || receipt.receiptNumber !== item.receiptNumber
    || receipt.totalAmount !== item.totalAmount || !Array.isArray(receipt.tenders) || !Array.isArray(receipt.units)
    || !receipt.units.length || receipt.units.some(unit => !Array.isArray(unit.options))
    || receipt.units.reduce((sum, unit) => sum + cents(unit.price), 0) !== cents(item.totalAmount)) {
    throw new Error('Unexpected payment receipt.')
  }
  return receipt
}
