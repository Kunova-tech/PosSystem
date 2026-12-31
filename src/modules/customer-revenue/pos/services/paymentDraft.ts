import type { PaymentMethod } from './paymentService'

export type DraftTender = { method: PaymentMethod; cents: number }
export const money = (cents: number) => `RM ${(cents / 100).toFixed(2)}`
export const autoFill = (method: Pick<PaymentMethod, 'methodType'>) => method.methodType === 'CARD' || method.methodType === 'QR'

export function quickCash(cents: number) {
  const steps = cents < 5000 ? [5, 10, 20, 50, 100] : [5, 10, 50, 100]
  const choices = new Set(steps.map(step => (Math.floor(cents / (step * 100)) + 1) * step * 100))
  for (let next = (Math.floor(cents / 10000) + 1) * 10000; choices.size < 3; next += 10000) choices.add(next)
  return [...choices].sort((a, b) => a - b).slice(0, 3)
}

export function keyAmount(raw: string, key: string, replace: boolean) {
  if (key === 'Backspace') return raw.slice(0, -1)
  if (key === 'Delete') return ''
  if (!/^[0-9.]$/.test(key)) return raw
  const next = ((replace ? '' : raw) + key).replace(/^0+(?=\d)/, '').replace(/^\./, '0.')
  return /^\d{1,14}(\.\d{0,2})?$/.test(next) ? next : raw
}

export function paymentPreview(remaining: number, raw: string, method: PaymentMethod, staged: number) {
  const [whole, fraction = ''] = raw.split('.')
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  const partial = cents > 0 && cents < remaining
  const excess = cents > remaining && method.methodType !== 'CASH'
  // Reserve the last tender for the outstanding balance.
  const limit = staged >= 49 && partial
  const valid = Number.isSafeInteger(cents) && cents > 0 && remaining > 0 && !excess && !limit && staged < 50
  return { cents, partial, excess, limit, valid, change: excess ? 0 : Math.max(0, cents - remaining),
    left: Math.max(0, remaining - cents) }
}
