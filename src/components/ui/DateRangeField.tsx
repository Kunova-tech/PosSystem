import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { IconCalendar } from '@/components/icons/Icons'
import { Button } from './Button'
import { DateCalendar } from './DateCalendar'
import { addMonths, parseDay, presetRange, previewRange, validRange, zonedDate, type DateRange, type RangePreset } from './dateRange'
import './DateRangeField.css'

type Props = { id: string; label: string; value: DateRange; onChange: (range: DateRange) => void; onApply?: (range: DateRange) => void; timeZone: string }
type Endpoint = 'from' | 'to'
const PRESETS: RangePreset[] = ['today', 'yesterday', 'thisWeek', 'lastWeek', 'thisMonth', 'lastMonth', 'thisYear', 'lastYear']
function display(value: string) { return value.replaceAll('-', '/') }

export function DateRangeField({ id, label, value, onChange, onApply, timeZone }: Props) {
  const { t, i18n } = useTranslation()
  const formatSelection = (date: string) => date
    ? new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'short', year: 'numeric' }).format(parseDay(date))
    : '—'
  const popupId = useId()
  const trigger = useRef<HTMLDivElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState<DateRange>(value)
  const [active, setActive] = useState<Endpoint>('from')
  const [anchor, setAnchor] = useState<string | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const [hoveredPreset, setHoveredPreset] = useState<DateRange | undefined>()
  const [preset, setPreset] = useState<RangePreset | null>(null)
  const [leftMonth, setLeftMonth] = useState(() => addMonths(parseDay(value.from || zonedDate(new Date(), timeZone)), 0))
  const [position, setPosition] = useState({ left: 0, top: 0 })
  const [pointer, setPointer] = useState({ left: 24, above: false })
  const today = zonedDate(new Date(), timeZone)
  const preview = validRange(pending) ? undefined
    : hoveredPreset ?? previewRange({ from: anchor ?? '', to: '' }, 'to', hovered)
  const valid = validRange(pending) || (!pending.from && !pending.to)
  const reversed = Boolean(pending.from && pending.to && pending.from > pending.to)
  function close(restore = false) { setOpen(false); if (restore) trigger.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true }) }
  function openPicker() {
    setPending(value); setPreset(null); setActive('from'); setAnchor(null); setHovered(null); setHoveredPreset(undefined)
    const left = addMonths(parseDay(value.from || today), 0)
    setLeftMonth(left); setOpen(true)
  }
  function selectDate(date: string) {
    setHovered(null)
    setHoveredPreset(undefined)
    setPreset(null)
    if (anchor === null) {
      setPending({ from: date, to: '' })
      setAnchor(date)
      setActive('to')
    } else {
      setPending(date < anchor ? { from: date, to: anchor } : { from: anchor, to: date })
      setAnchor(null)
      setActive('from')
    }
  }
  function choosePreset(next: RangePreset) {
    const range = presetRange(next, new Date(), timeZone)
    setHovered(null)
    setHoveredPreset(undefined)
    setPending(range); setAnchor(null); setPreset(next); setActive('from')
    const left = addMonths(parseDay(range.from), 0)
    setLeftMonth(left)
  }
  useLayoutEffect(() => {
    if (!open) return
    const boundary = trigger.current?.closest('dialog, .activity-filter-panel')
    function place() {
      const anchor = trigger.current?.getBoundingClientRect()
      const panel = popup.current
      if (!anchor || !panel) return
      const gap = 8
      const bounds = boundary?.getBoundingClientRect()
      const minLeft = Math.max(gap, (bounds?.left ?? 0) + gap)
      const maxRight = Math.min(window.innerWidth - gap, (bounds?.right ?? window.innerWidth) - gap)
      panel.style.maxWidth = `${Math.max(1, maxRight - minLeft)}px`
      const left = Math.max(minLeft, Math.min(anchor.left, maxRight - panel.offsetWidth))
      const top = anchor.bottom + gap + panel.offsetHeight <= window.innerHeight - gap ? anchor.bottom + gap : Math.max(gap, anchor.top - panel.offsetHeight - gap)
      const endpoint = trigger.current?.querySelector<HTMLButtonElement>('button')?.getBoundingClientRect()
      const pointerLeft = Math.max(16, Math.min((endpoint ? endpoint.left + endpoint.width / 2 : anchor.left + 24) - left, panel.offsetWidth - 16))
      const above = top < anchor.top
      setPointer(previous => previous.left === pointerLeft && previous.above === above ? previous : { left: pointerLeft, above })
      setPosition(previous => previous.left === left && previous.top === top ? previous : { left, top })
    }
    place()
    const observer = new ResizeObserver(place)
    if (popup.current) observer.observe(popup.current)
    if (trigger.current) observer.observe(trigger.current)
    if (boundary) observer.observe(boundary)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => { observer.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [open, active])
  useEffect(() => {
    if (!open) return
    function outside(event: PointerEvent) {
      const node = event.target as Node
      if (!popup.current?.contains(node) && !trigger.current?.contains(node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  return <div className="ui-date-range">
    <div ref={trigger} className="ui-date-range__trigger-wrap">
      <button type="button" id={id} className="ui-date-field__trigger ui-date-range__single-trigger"
        aria-label={label} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? popupId : undefined}
        onClick={() => open ? close(true) : openPicker()}>
        <span>{value.from || value.to ? [value.from ? display(value.from) : t('dateRange.start'), value.to ? display(value.to) : t('dateRange.end')].join(' – ') : label}</span>
        <IconCalendar aria-hidden="true" />
      </button>
    </div>
    {open && createPortal(<div ref={popup} id={popupId} className="ui-date-range__popup" role="dialog" aria-label={label} style={position}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true) } }}
      onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node) && !trigger.current?.contains(event.relatedTarget as Node)) close() }}>
      <span aria-hidden="true" className="ui-date-range__pointer" data-above={pointer.above} style={{ left: pointer.left }} />
      <div className="ui-date-range__scroll">
      <div className="ui-date-range__body">
        <nav className="ui-date-range__presets" aria-label={t('dateRange.presets')} onPointerLeave={() => setHoveredPreset(undefined)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setHoveredPreset(undefined) }}>
          {PRESETS.map(item => <Button key={item} variant="ghost" aria-pressed={preset === item} onPointerEnter={() => setHoveredPreset(presetRange(item, new Date(), timeZone))} onFocus={() => setHoveredPreset(presetRange(item, new Date(), timeZone))} onClick={() => choosePreset(item)}>{t('dateRange.preset.' + item)}</Button>)}
        </nav>
        <div className="ui-date-range__main">
          <div className="ui-date-range__calendars" onPointerLeave={() => setHovered(null)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setHovered(null) }}>
            <DateCalendar month={leftMonth} onMonthChange={setLeftMonth} value={pending[active].slice(0, 10)} range={pending} preview={preview} hoveredDate={hoveredPreset ? null : hovered} onPreview={setHovered} today={today} onChange={selectDate} dropdownNavigation weekStartsOn={1} autoFocus />
          </div>
          <div className="ui-date-range__selection" aria-live="polite">
            <div><span>{t('dateRange.start')}</span><strong>{formatSelection(pending.from)}</strong></div>
            <div><span>{t('dateRange.end')}</span><strong>{formatSelection(pending.to)}</strong></div>
          </div>
          {reversed && <p className="ui-date-range__error" role="alert">{t('dateRange.invalid')}</p>}
        </div>
      </div>
      <footer className="ui-date-range__footer"><Button variant="ghost" onClick={() => { setPending({ from: '', to: '' }); setAnchor(null); setActive('from'); setHovered(null); setHoveredPreset(undefined); setPreset(null) }}>{t('dateField.clear')}</Button><Button variant="secondary" onClick={() => close(true)}>{t('dateRange.cancel')}</Button><Button disabled={!valid} onClick={() => { onChange(pending); onApply?.(pending); close(true) }}>{t('dateField.apply')}</Button></footer>
      </div>
    </div>, trigger.current?.closest('dialog') ?? document.body)}
  </div>
}
