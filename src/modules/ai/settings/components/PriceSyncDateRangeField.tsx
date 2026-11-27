// Copied from the Activity date-range component; only modal placement is adapted.
import { Fragment as ReactFragment, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { IconCalendar } from '@/components/icons/Icons'
import { Button } from '@/components/ui/Button'
import { PriceSyncDateCalendar } from './PriceSyncDateCalendar'
import { addMonths, parseDay, presetRange, previewRange, validRange, zonedDate, type DateRange, type RangePreset } from '@/components/ui/dateRange'
import './PriceSyncDateRangeField.css'

type Props = { id: string; label: string; value: DateRange; onChange: (range: DateRange) => void; onApply?: (range: DateRange) => void; timeZone: string }
type Endpoint = 'from' | 'to'
const PRESETS: RangePreset[] = ['today', 7, 14, 30, 90]
function display(value: string) { return value.replaceAll('-', '/') }

export function PriceSyncDateRangeField({ id, label, value, onChange, onApply, timeZone }: Props) {
  const { t } = useTranslation()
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
  const [rightMonth, setRightMonth] = useState(() => addMonths(parseDay(value.from || zonedDate(new Date(), timeZone)), 1))
  const [position, setPosition] = useState({ left: 0, top: 0 })
  const [pointer, setPointer] = useState({ left: 24, above: false })
  const today = zonedDate(new Date(), timeZone)
  const preview = validRange(pending) ? undefined
    : hoveredPreset ?? previewRange({ from: anchor ?? '', to: '' }, 'to', hovered)
  const shown = open ? preview ?? pending : value
  const valid = validRange(pending) || (!pending.from && !pending.to)
  const reversed = Boolean(pending.from && pending.to && pending.from > pending.to)
  function close(restore = false) { setOpen(false); if (restore) trigger.current?.querySelector<HTMLButtonElement>('[data-endpoint="' + active + '"]')?.focus() }
  function openPicker(endpoint: Endpoint) {
    document.dispatchEvent(new CustomEvent('ai-price-sync-overlay-open', {detail: trigger.current}))
    setPending(value); setPreset(null); setActive(validRange(value) ? endpoint : 'from'); setAnchor(null); setHovered(null); setHoveredPreset(undefined)
    const left = addMonths(parseDay(value[endpoint] || value.from || today), endpoint === 'to' ? -1 : 0)
    setLeftMonth(left); setRightMonth(addMonths(left, 1)); setOpen(true)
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
    setLeftMonth(left); setRightMonth(addMonths(left, 1))
  }
  useLayoutEffect(() => {
    if (!open) return
    const boundary = trigger.current?.closest('dialog')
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
      const minTop = Math.max(gap, (bounds?.top ?? 0) + gap)
      const maxBottom = Math.min(window.innerHeight - gap, (bounds?.bottom ?? window.innerHeight) - gap)
      const below = Math.max(0, maxBottom - anchor.bottom - gap)
      const aboveSpace = Math.max(0, anchor.top - minTop - gap)
      const scroll = panel.querySelector<HTMLElement>('.ai-price-sync-date-range__scroll')
      if (scroll) scroll.style.maxHeight = Math.max(below, aboveSpace) + 'px'
      const top = panel.offsetHeight <= below ? anchor.bottom + gap : Math.max(minTop, anchor.top - panel.offsetHeight - gap)
      const endpoint = trigger.current?.querySelector<HTMLButtonElement>('[data-endpoint="' + active + '"]')?.getBoundingClientRect()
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
  useEffect(() => {
    if (!open) return
    function otherOverlay(event: Event) {
      if ((event as CustomEvent).detail !== trigger.current) setOpen(false)
    }
    document.addEventListener('ai-price-sync-overlay-open', otherOverlay)
    return () => document.removeEventListener('ai-price-sync-overlay-open', otherOverlay)
  }, [open])
  return <div className="ai-price-sync-date-range">
    <div ref={trigger} className="ai-price-sync-date-field__trigger ai-price-sync-date-range__trigger" role="group" aria-label={label} data-open={open} data-active-endpoint={active}
      onKeyDown={event => { if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(true) } }}
      onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node) && !popup.current?.contains(event.relatedTarget as Node)) close() }}>
      {(['from', 'to'] as const).map((endpoint, index) => <ReactFragment key={endpoint}>
        {index === 1 && <span aria-hidden="true" className="ai-price-sync-date-range__arrow">→</span>}
        <button type="button" id={endpoint === 'from' ? id : id + '-to'} data-endpoint={endpoint}
          className="ai-price-sync-date-range__endpoint-trigger" data-active={open && active === endpoint}
          aria-label={t(endpoint === 'from' ? 'dateRange.start' : 'dateRange.end') + (shown[endpoint] ? ': ' + display(shown[endpoint]) : '')}
          aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? popupId : undefined}
          onClick={() => { if (!open) openPicker(endpoint); else { setActive(endpoint); setHovered(null); setHoveredPreset(undefined) } }}>
          <span className={open && preview && shown[endpoint] !== pending[endpoint] ? 'ai-price-sync-date-range__value--preview' : !shown[endpoint] ? 'ai-price-sync-date-field__placeholder' : undefined}>
            {shown[endpoint] ? display(shown[endpoint]) : t(endpoint === 'from' ? 'dateRange.start' : 'dateRange.end')}
          </span>
          {endpoint === 'to' && <IconCalendar aria-hidden="true" />}
        </button>
      </ReactFragment>)}
    </div>
    {open && createPortal(<div ref={popup} id={popupId} className="ai-price-sync-date-range__popup" role="dialog" aria-label={label} style={position}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true) } }}
      onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node) && !trigger.current?.contains(event.relatedTarget as Node)) close() }}>
      <span aria-hidden="true" className="ai-price-sync-date-range__pointer" data-above={pointer.above} style={{ left: pointer.left }} />
      <div className="ai-price-sync-date-range__scroll">
      <div className="ai-price-sync-date-range__body">
        <nav className="ai-price-sync-date-range__presets" aria-label={t('dateRange.presets')} onPointerLeave={() => setHoveredPreset(undefined)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setHoveredPreset(undefined) }}>
          {PRESETS.map(item => <Button key={item} variant="ghost" aria-pressed={preset === item} onPointerEnter={() => setHoveredPreset(presetRange(item, new Date(), timeZone))} onFocus={() => setHoveredPreset(presetRange(item, new Date(), timeZone))} onClick={() => choosePreset(item)}>{item === 'today' ? t('dateField.today') : t('dateRange.lastDays', { count: item })}</Button>)}
        </nav>
        <div className="ai-price-sync-date-range__main">
          <div className="ai-price-sync-date-range__calendars" onPointerLeave={() => setHovered(null)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setHovered(null) }}>
            <PriceSyncDateCalendar month={leftMonth} onMonthChange={setLeftMonth} value={pending[active].slice(0, 10)} range={pending} preview={preview} hoveredDate={hoveredPreset ? null : hovered} onPreview={setHovered} today={today} onChange={selectDate} autoFocus />
            <PriceSyncDateCalendar month={rightMonth} onMonthChange={setRightMonth} value={pending[active].slice(0, 10)} range={pending} preview={preview} hoveredDate={hoveredPreset ? null : hovered} onPreview={setHovered} today={today} onChange={selectDate} />
          </div>
          {reversed && <p className="ai-price-sync-date-range__error" role="alert">{t('dateRange.invalid')}</p>}
        </div>
      </div>
      <footer className="ai-price-sync-date-range__footer"><Button variant="ghost" onClick={() => { setPending({ from: '', to: '' }); setAnchor(null); setActive('from'); setHovered(null); setHoveredPreset(undefined); setPreset(null) }}>{t('dateField.clear')}</Button><Button variant="secondary" onClick={() => close(true)}>{t('dateRange.cancel')}</Button><Button disabled={!valid} onClick={() => { onChange(pending); onApply?.(pending); close(true) }}>{t('dateField.apply')}</Button></footer>
      </div>
    </div>, trigger.current?.closest('dialog') ?? document.body)}
  </div>
}
