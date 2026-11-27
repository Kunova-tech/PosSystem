import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { IconChevronDown } from '@/components/icons/Icons'
import { Button } from './Button'
import { addMonths, dateKey } from './dateRange'
import './DateField.css'

type Props = {
  month: Date; onMonthChange: (date: Date) => void; value: string; onChange: (date: string) => void
  range?: { from: string; to: string }; preview?: { from: string; to: string }; hoveredDate?: string | null; onPreview?: (date: string | null) => void; today: string; autoFocus?: boolean
  dropdownNavigation?: boolean
  weekStartsOn?: 0 | 1
}

type CalendarView = 'days' | 'months' | 'years'
const MIN_YEAR = 1000
const MAX_YEAR = 9999
function yearPage(year: number) { return Math.max(MIN_YEAR, Math.min(MAX_YEAR - 11, Math.floor(year / 12) * 12)) }

export function DateCalendar({ month, onMonthChange, value, onChange, range, preview, hoveredDate, onPreview, today, autoFocus = false, dropdownNavigation = false, weekStartsOn = 0 }: Props) {
  const { t, i18n } = useTranslation()
  const initial = value && value.slice(0, 7) === dateKey(month).slice(0, 7) ? value : dateKey(month)
  const [focused, setFocused] = useState(initial)
  const [view, setView] = useState<CalendarView>('days')
  const [firstYear, setFirstYear] = useState(() => yearPage(month.getFullYear()))
  const pickerId = useId()
  const shouldFocus = useRef(autoFocus)
  const headingToFocus = useRef<Exclude<CalendarView, 'days'> | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const firstWeekday = new Date(month.getFullYear(), month.getMonth(), 1).getDay()
  const start = new Date(month.getFullYear(), month.getMonth(), 1 - (firstWeekday - weekStartsOn + 7) % 7)
  const days = Array.from({ length: 42 }, (_, index) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + index))
  const weekdays = Array.from({ length: 7 }, (_, index) => new Date(2024, 0, 7 + weekStartsOn + index))
  const tabDate = focused.slice(0, 7) === dateKey(month).slice(0, 7) ? focused : dateKey(month)
  useEffect(() => {
    if (view === 'days' && headingToFocus.current) {
      root.current?.querySelector<HTMLButtonElement>('[data-calendar-heading="' + headingToFocus.current + '"]')?.focus()
      headingToFocus.current = null
      shouldFocus.current = false
      return
    }
    if (shouldFocus.current) {
      const selector = view === 'days' ? '[data-date="' + tabDate + '"]'
        : view === 'months' ? '[data-month="' + month.getMonth() + '"]'
        : '[data-year="' + month.getFullYear() + '"]'
      const target = root.current?.querySelector<HTMLButtonElement>(selector)
        ?? root.current?.querySelector<HTMLButtonElement>('[data-period]')
      target?.focus()
      shouldFocus.current = false
    }
  }, [tabDate, month, view, firstYear])
  useEffect(() => {
    if (view === 'days') return
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) {
        shouldFocus.current = false
        headingToFocus.current = null
        setView('days')
      }
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [view])
  function openView(next: Exclude<CalendarView, 'days'>) {
    onPreview?.(null)
    if (view === next) { headingToFocus.current = next; setView('days'); return }
    if (next === 'years') setFirstYear(yearPage(month.getFullYear()))
    shouldFocus.current = true
    setView(next)
  }
  function browse(direction: number) {
    onPreview?.(null)
    if (view === 'years') {
      shouldFocus.current = true
      setFirstYear(current => Math.max(MIN_YEAR, Math.min(MAX_YEAR - 11, current + direction * 12)))
    } else {
      onMonthChange(addMonths(month, direction * (view === 'months' ? 12 : 1)))
    }
  }
  function chooseMonth(index: number) {
    const next = new Date(month.getFullYear(), index, 1)
    setFocused(dateKey(next))
    shouldFocus.current = true
    onMonthChange(next)
    setView('days')
  }
  function chooseYear(year: number) {
    shouldFocus.current = true
    onMonthChange(new Date(year, month.getMonth(), 1))
    setView('months')
  }
  function onPeriodKey(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-period]'))
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (current < 0) return
    let next = current
    switch (event.key) {
      case 'ArrowLeft': next--; break
      case 'ArrowRight': next++; break
      case 'ArrowUp': next -= 3; break
      case 'ArrowDown': next += 3; break
      case 'Home': next = 0; break
      case 'End': next = buttons.length - 1; break
      default: return
    }
    event.preventDefault()
    buttons[Math.max(0, Math.min(buttons.length - 1, next))]?.focus()
  }
  function onKey(event: KeyboardEvent<HTMLButtonElement>, date: Date) {
    const next = new Date(date)
    switch (event.key) {
      case 'ArrowLeft': next.setDate(next.getDate() - 1); break
      case 'ArrowRight': next.setDate(next.getDate() + 1); break
      case 'ArrowUp': next.setDate(next.getDate() - 7); break
      case 'ArrowDown': next.setDate(next.getDate() + 7); break
      case 'Home': next.setDate(next.getDate() - (next.getDay() - weekStartsOn + 7) % 7); break
      case 'End': next.setDate(next.getDate() + 6 - (next.getDay() - weekStartsOn + 7) % 7); break
      case 'PageUp':
      case 'PageDown': {
        const target = addMonths(date, event.key === 'PageUp' ? -1 : 1)
        next.setTime(target.getTime())
        next.setDate(Math.min(date.getDate(), new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()))
        break
      }
      default: return
    }
    event.preventDefault()
    shouldFocus.current = true
    setFocused(dateKey(next))
    onPreview?.(dateKey(next))
    onMonthChange(addMonths(next, 0))
  }
  const previousDisabled = view === 'years' ? firstYear <= MIN_YEAR
    : view === 'months' ? month.getFullYear() <= MIN_YEAR
    : month.getFullYear() <= MIN_YEAR && month.getMonth() === 0
  const nextDisabled = view === 'years' ? firstYear + 11 >= MAX_YEAR
    : view === 'months' ? month.getFullYear() >= MAX_YEAR
    : month.getFullYear() >= MAX_YEAR && month.getMonth() === 11
  const previousLabel = view === 'years' ? 'dateField.previousYears' : view === 'months' ? 'dateField.previousYear' : 'dateField.previousMonth'
  const nextLabel = view === 'years' ? 'dateField.nextYears' : view === 'months' ? 'dateField.nextYear' : 'dateField.nextMonth'
  const titleParts = new Intl.DateTimeFormat(i18n.language, { year: 'numeric', month: 'long' }).formatToParts(month)
    .filter(part => part.type === 'month' || part.type === 'year')
  const yearFormatter = new Intl.NumberFormat(i18n.language, { useGrouping: false })
  const yearLabel = (year: number) => yearFormatter.format(year)
  const yearOptions = useMemo(() => {
    if (!dropdownNavigation) return null
    const formatter = new Intl.NumberFormat(i18n.language, { useGrouping:false })
    return Array.from({length:MAX_YEAR-MIN_YEAR+1},(_,index) => {
      const year = MIN_YEAR + index
      return <option key={year} value={year}>{formatter.format(year)}</option>
    })
  }, [dropdownNavigation, i18n.language])
  return <div ref={root} className="ui-date-calendar" data-view={view}
    onKeyDown={event => {
      if (event.key === 'Escape' && view !== 'days') {
        event.preventDefault()
        event.stopPropagation()
        headingToFocus.current = view
        setView('days')
      }
    }}>
    <header className="ui-date-field__header">
      <Button variant="ghost" size="icon" disabled={previousDisabled} aria-label={t(previousLabel)} onClick={() => browse(-1)}>‹</Button>
      {dropdownNavigation ? <div className="ui-date-calendar__dropdowns">
        <select aria-label={t('dateField.chooseMonth')} value={month.getMonth()} onChange={event => {
          onPreview?.(null); onMonthChange(new Date(month.getFullYear(), Number(event.target.value), 1))
        }}>{Array.from({length:12},(_,index)=><option key={index} value={index}>{new Intl.DateTimeFormat(i18n.language,{month:'long'}).format(new Date(2024,index,1))}</option>)}</select>
        <select aria-label={t('dateField.chooseYear')} value={month.getFullYear()} onChange={event => {
          onPreview?.(null); onMonthChange(new Date(Number(event.target.value), month.getMonth(), 1))
        }}>{yearOptions}</select>
      </div> : <div className="ui-date-calendar__heading" aria-live="polite">
        {view === 'years' ? <Button variant="ghost" className="ui-date-calendar__title" data-calendar-heading="years" title={t('dateField.showDays')} aria-label={t('dateField.showDays')} aria-expanded aria-controls={pickerId} onClick={() => openView('years')}><span className="ui-date-calendar__title-label">{yearLabel(firstYear)}–{yearLabel(firstYear + 11)}</span><IconChevronDown className="ui-date-calendar__chevron" aria-hidden="true" /></Button>
          : titleParts.map(part => {
            const next = part.type === 'month' ? 'months' : 'years'
            const label = new Intl.DateTimeFormat(i18n.language, part.type === 'month' ? { month: 'long' } : { year: 'numeric' }).format(month)
            const hint = t(next === 'months' ? 'dateField.chooseMonth' : 'dateField.chooseYear') + ': ' + label
            return <Button key={part.type} variant="ghost" className="ui-date-calendar__title" data-calendar-heading={next} title={hint} aria-label={hint} aria-expanded={view === next} aria-controls={view === next ? pickerId : undefined} onClick={() => openView(next)}>
              <span className="ui-date-calendar__title-label">{label}</span>
              <IconChevronDown className="ui-date-calendar__chevron" aria-hidden="true" />
            </Button>
          })}
      </div>}
      <Button variant="ghost" size="icon" disabled={nextDisabled} aria-label={t(nextLabel)} onClick={() => browse(1)}>›</Button>
    </header>
    <div className="ui-date-calendar__body">
    <div className="ui-date-calendar__dates" data-hidden={view !== 'days'} aria-hidden={view !== 'days' || undefined} inert={view !== 'days'}>
    <div className="ui-date-field__weekdays" aria-hidden="true">{weekdays.map(day => <span key={day.getDay()}>{new Intl.DateTimeFormat(i18n.language, { weekday: 'short' }).format(day)}</span>)}</div>
    <div className="ui-date-field__days">{days.map(date => {
      const key = dateKey(date)
      const outside = date.getMonth() !== month.getMonth()
      const shownRange = preview ?? range
      const selected = range ? key === range.from || key === range.to : key === value
      const edge = !outside && (shownRange ? key === shownRange.from || key === shownRange.to : key === value)
      const inside = !outside && shownRange && shownRange.from && shownRange.to && key > shownRange.from && key < shownRange.to
      const hasRange = !outside && shownRange && shownRange.from && shownRange.to && shownRange.from < shownRange.to
      return <button type="button" key={key} data-date={key} data-range-start={hasRange && key === shownRange.from ? true : undefined} data-range-end={hasRange && key === shownRange.to ? true : undefined} data-hover-endpoint={!outside && key === hoveredDate ? true : undefined} className={'ui-date-field__day' + (outside ? ' ui-date-field__day--outside' : '') + (edge ? ' ui-date-field__day--selected' : '') + (inside ? ' ui-date-field__day--in-range' : '')}
        tabIndex={key === tabDate ? 0 : -1} aria-label={new Intl.DateTimeFormat(i18n.language, { dateStyle: 'full' }).format(date)} aria-pressed={selected} aria-current={key === today ? 'date' : undefined}
        onPointerEnter={() => onPreview?.(outside ? null : key)} onKeyDown={event => onKey(event, date)} onClick={() => { setFocused(key); onChange(key) }}>{date.getDate()}</button>
    })}</div>
    </div>
    {view !== 'days' && <div id={pickerId} className="ui-date-calendar__periods" role="group" aria-label={t(view === 'months' ? 'dateField.chooseMonth' : 'dateField.chooseYear')} onKeyDown={onPeriodKey}>
      {Array.from({ length: 12 }, (_, index) => view === 'months'
        ? <Button key={index} variant="ghost" className="ui-date-calendar__period" data-period data-month={index} aria-pressed={index === month.getMonth()} aria-label={new Intl.DateTimeFormat(i18n.language, { month: 'long', year: 'numeric' }).format(new Date(month.getFullYear(), index, 1))} onClick={() => chooseMonth(index)}>{new Intl.DateTimeFormat(i18n.language, { month: 'short' }).format(new Date(month.getFullYear(), index, 1))}</Button>
        : <Button key={firstYear + index} variant="ghost" className="ui-date-calendar__period" data-period data-year={firstYear + index} aria-pressed={firstYear + index === month.getFullYear()} onClick={() => chooseYear(firstYear + index)}>{yearLabel(firstYear + index)}</Button>)}
    </div>}
    </div>
  </div>
}
