import { useEffect, useRef, useState } from 'react'
import { SidebarSelect, type SidebarSelectOption } from '@/components/navigation/SidebarSelect'
import { IconFilter } from '@/components/icons/Icons'
import './ColumnFilter.css'

type ColumnFilterProps = {
  id: string
  label: string
  value: string
  options: SidebarSelectOption[]
  onChange: (value: string) => void
}

export function ColumnFilter({ id, label, value, options, onChange }: ColumnFilterProps) {
  const [open, setOpen] = useState(false)
  const wasOpen = useRef(false)
  const selected = options.find(option => typeof option === 'string' ? option === value : option.value === value)
  const selectedLabel = typeof selected === 'string' ? selected : selected?.label ?? value

  useEffect(() => {
    if (!open && wasOpen.current) document.getElementById(id)?.focus({ preventScroll: true })
    wasOpen.current = open
  }, [open, id])

  useEffect(() => {
    if (!open) return
    const menu = document.getElementById(`${id}-list`)
    menu?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus()
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || !menu?.contains(document.activeElement)) return
      const choices = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="option"]'))
      if (!choices.length) return
      event.preventDefault()
      const current = choices.indexOf(document.activeElement as HTMLButtonElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length
      choices[next].focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, id])

  return <span className="ui-column-filter-wrap"><SidebarSelect id={id} label={`${label}: ${selectedLabel}`} title={`${label}: ${selectedLabel}`} value={value} options={options} onChange={onChange} hideLabel menuPortal menuWidth={184} open={open} onOpenChange={setOpen} className={`ui-column-filter${value !== 'all' ? ' is-filtered' : ''}`} triggerContent={<IconFilter />} /></span>
}
