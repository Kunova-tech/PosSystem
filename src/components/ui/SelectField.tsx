import { useEffect, useLayoutEffect, useRef, useState, type AriaAttributes } from 'react'
import { IconChevron } from '@/components/navigation/SidebarIcons'
import './SelectField.css'
import { SearchableSelectField } from './SearchableSelectField'

export type SelectFieldProps = Pick<AriaAttributes, 'aria-invalid' | 'aria-describedby' | 'aria-required'> & {
  id: string
  label: string
  title?: string
  value: string
  options: { value: string; label: string; disabled?: boolean; parentValue?: string | null; groups?: string[] }[]
  picker?: { popupWidth?: number; boundarySelector?: string; tree?: boolean; hideGroupHeadings?: boolean; searchLabel: string; clearLabel: string; emptyLabel: string; expandLabel: string; collapseLabel: string }
  /** Optional multi-selection for the searchable picker. */
  multiple?: { values: string[]; summary: string; onToggle: (value: string) => void }
  disabled?: boolean
  onChange: (value: string) => void
}

export function SelectField(props: SelectFieldProps) {
  return props.picker ? <SearchableSelectField {...props} /> : <PlainSelectField {...props} />
}

function PlainSelectField({ id, label, title, value, options, disabled, onChange,
  'aria-invalid': invalid, 'aria-describedby': describedBy, 'aria-required': required }: SelectFieldProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!open) return
    const list = listRef.current
    const trigger = triggerRef.current
    if (!list || !trigger || !list.closest('dialog, [role="dialog"], [role="alertdialog"]') || !('showPopover' in list)) return
    // A top-layer popover escapes modal overflow without moving the form or its scroll position.
    const limit = parseFloat(getComputedStyle(list).maxHeight) || 192
    list.setAttribute('popover', 'manual')
    list.dataset.floating = 'true'
    function position() {
      if (!list || !trigger) return
      const rect = trigger.getBoundingClientRect()
      const gap = 8
      const below = Math.max(0, window.innerHeight - rect.bottom - gap * 2)
      const above = Math.max(0, rect.top - gap * 2)
      list.style.width = `${Math.min(rect.width, window.innerWidth - gap * 2)}px`
      const desired = Math.min(limit, list.scrollHeight + 2)
      const upwards = below < desired && above > below
      list.style.maxHeight = `${Math.min(limit, upwards ? above : below)}px`
      const height = list.getBoundingClientRect().height
      list.style.left = `${Math.max(gap, Math.min(rect.left, window.innerWidth - list.offsetWidth - gap))}px`
      list.style.top = `${upwards ? Math.max(gap, rect.top - gap - height) : rect.bottom + gap}px`
    }
    list.showPopover()
    position()
    const observer = new ResizeObserver(position)
    observer.observe(trigger)
    window.addEventListener('resize', position)
    const onScroll = (event: Event) => { if (!list.contains(event.target as Node)) position() }
    document.addEventListener('scroll', onScroll, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', position)
      document.removeEventListener('scroll', onScroll, true)
      if (list.matches(':popover-open')) list.hidePopover()
      list.removeAttribute('popover')
      delete list.dataset.floating
    }
  }, [open, options])

  useEffect(() => {
    if (!open) return
    const list = listRef.current
    const selected = list?.querySelector<HTMLButtonElement>('[aria-selected="true"]:not(:disabled)')
    const target = selected || list?.querySelector<HTMLButtonElement>('[role="option"]:not(:disabled)')
    target?.focus({ preventScroll: true })
    function closeOutside(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [open])

  return (
    <div className="ui-select-field" ref={rootRef}>
      <button type="button" id={id} ref={triggerRef} title={title} className="ui-select-field__trigger" role="combobox" aria-label={label} aria-invalid={invalid} aria-describedby={describedBy} aria-required={required} aria-expanded={open} aria-haspopup="listbox" aria-controls={`${id}-options`} disabled={disabled}
        onClick={() => setOpen(current => !current)}
        onKeyDown={event => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOpen(true) } }}>
        <span>{options.find(option => option.value === value)?.label}</span><IconChevron aria-hidden="true" />
      </button>
      {open ? <div id={`${id}-options`} className="ui-select-field__list" role="listbox" aria-label={label} ref={listRef}
        onKeyDown={event => {
          const buttons = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)') || [])
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
          if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            event.preventDefault()
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
            buttons[next]?.focus()
          } else if (event.key === 'Escape' || event.key === 'Tab') {
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation() }
            triggerRef.current?.focus({ preventScroll: true })
            setOpen(false)
          } else if (event.key.length === 1 && event.key !== ' ') {
            const match = buttons.find((button, offset) => offset > index && button.textContent?.toLocaleLowerCase().startsWith(event.key.toLocaleLowerCase())) || buttons.find(button => button.textContent?.toLocaleLowerCase().startsWith(event.key.toLocaleLowerCase()))
            if (match) { event.preventDefault(); match.focus() }
          }
        }}>
        {options.map(option => <button type="button" role="option" tabIndex={-1} aria-selected={option.value === value} disabled={option.disabled} key={option.value} className="ui-select-field__option"
          onClick={() => { onChange(option.value); setOpen(false); triggerRef.current?.focus({ preventScroll: true }) }}>{option.label}</button>)}
      </div> : null}
    </div>
  )
}
