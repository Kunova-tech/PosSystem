export type DateRange = { from: string; to: string }
export type RangePreset = 'today' | 'yesterday' | 'thisWeek' | 'lastWeek' | 'thisMonth' | 'lastMonth' | 'thisYear' | 'lastYear' | 7 | 14 | 30 | 90

export function dateKey(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}
export function parseDay(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number)
  return new Date(year, month - 1, day)
}
export function addMonths(date: Date, offset: number) { return new Date(date.getFullYear(), date.getMonth() + offset, 1) }
export function zonedDate(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? ''
  return part('year') + '-' + part('month') + '-' + part('day')
}
export function presetRange(preset: RangePreset, now: Date, timeZone: string): DateRange {
  const to = zonedDate(now, timeZone)
  if (preset === 'today') return { from: to, to }
  const from = parseDay(to)
  const shift = (date: Date, days: number) => {
    const next = new Date(date)
    next.setDate(next.getDate() + days)
    return next
  }
  const year = from.getFullYear()
  const month = from.getMonth()
  const monday = shift(from, -((from.getDay() + 6) % 7))
  switch (preset) {
    case 'yesterday': {
      const yesterday = dateKey(shift(from, -1))
      return { from:yesterday, to:yesterday }
    }
    case 'thisWeek': return { from:dateKey(monday), to }
    case 'lastWeek': return { from:dateKey(shift(monday,-7)), to:dateKey(shift(monday,-1)) }
    case 'thisMonth': return { from:dateKey(new Date(year,month,1)), to }
    case 'lastMonth': return { from:dateKey(new Date(year,month-1,1)), to:dateKey(new Date(year,month,0)) }
    case 'thisYear': return { from:dateKey(new Date(year,0,1)), to }
    case 'lastYear': return { from:dateKey(new Date(year-1,0,1)), to:dateKey(new Date(year-1,11,31)) }
    default:
      // Retain numeric ranges for existing default filters, not the quick-choice menu.
      return { from:dateKey(shift(from,-(preset-1))), to }
  }
}
export function validRange(range: DateRange) { return Boolean(range.from && range.to && range.from <= range.to) }

// A hover preview changes only the visual range, never the pending selection.
export function previewRange(range: DateRange, endpoint: 'from' | 'to', hovered: string | null): DateRange | undefined {
  if (!hovered) return undefined
  const anchor = endpoint === 'from' ? range.to : range.from
  if (!anchor) return { from: hovered, to: hovered }
  return hovered < anchor ? { from: hovered, to: anchor } : { from: anchor, to: hovered }
}
