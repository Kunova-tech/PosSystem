import { useEffect, useId, useRef } from 'react'
import { SelectField } from './SelectField'
import './TableHeaderWithFilterComponent.css'

type TableHeaderWithFilterComponentProps = {
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
  additionalFilters?: {
    label: string
    value: string
    options: { value: string; label: string }[]
    onChange: (value: string) => void
  }[]
}

export function TableHeaderWithFilterComponent({ label, value, options, onChange, additionalFilters = [] }: TableHeaderWithFilterComponentProps) {
  const detailsRef = useRef<HTMLDetailsElement>(null)
  const id = useId()
  const filters = [{ label, value, options, onChange }, ...additionalFilters]

  useEffect(() => {
    function closeOnOutsideClick(event: PointerEvent) {
      if (!detailsRef.current?.contains(event.target as Node)) detailsRef.current?.removeAttribute('open')
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick)
  }, [])

  return <details ref={detailsRef} className="ui-table-header-filter" data-active={filters.some(filter => filter.value !== 'all')}>
    <summary aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16l-6.2 7.1v5.1l-3.6 1.8v-6.9L4 5Z" /></svg>
    </summary>
    <div className="ui-table-header-filter__menu">
      {filters.map((filter, index) => <label key={filter.label}>{filter.label}<SelectField
        id={`${id}-filter-${index}`}
        label={filter.label}
        value={filter.value}
        options={filter.options}
        onChange={nextValue => {
          filter.onChange(nextValue)
          detailsRef.current?.closest('.ui-table-panel')?.querySelectorAll<HTMLDetailsElement>('.ui-table-header-filter[open]')
            .forEach(dropdown => dropdown.removeAttribute('open'))
        }}
      /></label>)}
    </div>
  </details>
}
