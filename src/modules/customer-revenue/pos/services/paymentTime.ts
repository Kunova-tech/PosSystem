const fallbackZone = 'Asia/Kuala_Lumpur'

function createClock(timeZone: string) {
  const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'short', timeZone })
  const time = new Intl.DateTimeFormat('en-GB', { timeStyle: 'short', timeZone })
  const dateOf = (paidAt: string) => day.format(new Date(paidAt))
  const timeOf = (paidAt: string) => time.format(new Date(paidAt))
  return { timeZone, dateOf, timeOf, timestamp: (paidAt: string) => dateOf(paidAt) + ', ' + timeOf(paidAt) }
}

const fallback = createClock(fallbackZone)
let current = fallback

export function paymentClock(zone?: string) {
  if (!zone || zone === fallbackZone) return fallback
  if (zone === current.timeZone) return current
  try {
    current = createClock(zone)
    return current
  } catch {
    // An unsupported zone must not prevent the cashier from seeing a completed payment.
    return fallback
  }
}
