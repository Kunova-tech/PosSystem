// AI-owned select fork; menus remain in the native history dialog.
import { type AriaAttributes, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconChevron } from '@/components/navigation/SidebarIcons'
import { IconInfo } from '@/components/icons/Icons'
import './PriceSyncSelect.css'

/**
 * One entry in the picker. A plain string is enough for simple lists; pass an
 * object when the option needs a second line (a short description, a status,
 * etc.). `hint` renders below the label in a smaller muted font and turns the
 * option into a two-line card.
 */
export type SidebarSelectOption =
  | string
  | {
      value: string
      label: string
      /** Optional second line. When present, the option grows to two rows. */
      hint?: string
      /** Separate information action; never changes the selected value. */
      infoLabel?: string
    }

type SidebarSelectProps = Pick<AriaAttributes, 'aria-invalid' | 'aria-describedby'> & {
  label: string
  value: string
  options: SidebarSelectOption[]
  onChange: (value: string) => void
  id?: string
  disabled?: boolean
  hideLabel?: boolean
  className?: string
  /** Optional native tooltip; useful when the selected value needs explaining. */
  title?: string
  /**
   * Controlled open state. When provided, the component no longer owns it —
   * the parent is then responsible for opening, closing, and enforcing
   * "only one popover at a time" alongside the model picker and settings
   * panel.
   */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  menuPortal?: boolean
  /** Keep the current option visible when reopening a long menu. */
  scrollSelectedIntoView?: boolean
  onOptionInfo?: (value: string) => void
}

type NormalizedOption = {
  value: string
  label: string
  hint?: string
  infoLabel?: string
}

function normalizeOptions(options: SidebarSelectOption[]): NormalizedOption[] {
  return options.map((option) =>
    typeof option === 'string' ? { value: option, label: option } : option,
  )
}

export function PriceSyncSelect({
  label,
  value,
  options,
  onChange,
  id,
  disabled = false,
  hideLabel = false,
  className = '',
  title,
  open: controlledOpen,
  onOpenChange,
  menuPortal = true,
  scrollSelectedIntoView = false,
  onOptionInfo,
}: SidebarSelectProps) {
  // `open` is potentially controlled. The uncontrolled path keeps its own
  // state under a distinct name; `setOpen` fans out to both the parent (via
  // onOpenChange) and the internal store.
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
  const open = controlledOpen ?? uncontrolledOpen
  const setOpen = (next: boolean) => {
    if (next) document.dispatchEvent(new CustomEvent('ai-price-sync-overlay-open', {detail: rootRef.current}))
    onOpenChange?.(next)
    if (controlledOpen === undefined) {
      setUncontrolledOpen(next)
    }
  }

  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLUListElement>(null)
  const generatedId = useId()
  const listId = id ? `${id}-list` : generatedId

  const items = normalizeOptions(options)
  const selected = items.find((item) => item.value === value) ?? null
  const selectedLabel = selected?.label ?? value
  const hasInfoActions = Boolean(onOptionInfo && items.some(item => item.infoLabel))
  useLayoutEffect(() => {
    if (!open || !menuPortal) return
    function position() {
      const trigger=rootRef.current?.querySelector('button'),menu=menuRef.current
      if(!trigger||!menu)return
      const rect = trigger.getBoundingClientRect()
      const dialog = rootRef.current?.closest('dialog')?.getBoundingClientRect()
      const topEdge = Math.max(8, (dialog?.top ?? 0) + 8)
      const bottomEdge = Math.min(window.innerHeight - 8, (dialog?.bottom ?? window.innerHeight) - 8)
      const leftEdge = Math.max(8, (dialog?.left ?? 0) + 8)
      const rightEdge = Math.min(window.innerWidth - 8, (dialog?.right ?? window.innerWidth) - 8)
      const below = Math.max(0, bottomEdge - rect.bottom - 6)
      const above = Math.max(0, rect.top - topEdge - 6)
      const wanted = Math.min(menu.scrollHeight, 240)
      const up = below < wanted && above > below
      const width = Math.min(rect.width, rightEdge - leftEdge)
      const height = Math.min(240, up ? above : below)
      Object.assign(menu.style, {
        position:'fixed', left:Math.max(leftEdge,Math.min(rect.left,rightEdge-width))+'px',
        width:width+'px', minWidth:'0', maxWidth:'none', maxHeight:height+'px',
        top:(up?rect.top-6-Math.min(menu.scrollHeight,height):rect.bottom+6)+'px',
        bottom:'auto', zIndex:'200',
      })
    }
    position();window.addEventListener('resize',position);window.addEventListener('scroll',position,true)
    return()=>{window.removeEventListener('resize',position);window.removeEventListener('scroll',position,true)}
  },[open,menuPortal,items.length])

  useLayoutEffect(() => {
    if (!open || !scrollSelectedIntoView) return
    const menu = menuRef.current
    const selectedOption = menu?.querySelector<HTMLElement>('[aria-selected="true"], [aria-checked="true"]')
    if (!menu || !selectedOption) return
    menu.scrollTop = Math.max(0, selectedOption.offsetTop - (menu.clientHeight - selectedOption.offsetHeight) / 2)
  }, [open, value, scrollSelectedIntoView])

  // Close on outside click and on Escape.
  useEffect(() => {
    if (!open) {
      return
    }

    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node) && !menuRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
        rootRef.current?.querySelector('button')?.focus({preventScroll:true})
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    function otherOverlay(event: Event) {
      if ((event as CustomEvent).detail !== rootRef.current) setOpen(false)
    }
    document.addEventListener('ai-price-sync-overlay-open', otherOverlay)
    return () => document.removeEventListener('ai-price-sync-overlay-open', otherOverlay)
  }, [open])
  const menu = open ? (
    <ul ref={menuRef} className="ai-price-sync-select__menu" id={listId}
      onKeyDown={event => {
        if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return
        event.preventDefault()
        const buttons=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"], [role="menuitemradio"]'))
        if (!buttons.length) return
        const current=buttons.indexOf(document.activeElement as HTMLButtonElement)
        const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(current+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length
        buttons[next]?.focus()
      }}
      role={hasInfoActions ? 'menu' : 'listbox'} aria-label={label}>
      {items.map(option => (
        <li key={option.value} role="presentation"
          className={hasInfoActions ? 'ai-price-sync-select__option-row' : undefined}>
          <button type="button" role={hasInfoActions ? 'menuitemradio' : 'option'}
            aria-selected={hasInfoActions ? undefined : option.value === value}
            aria-checked={hasInfoActions ? option.value === value : undefined}
            className={['ai-price-sync-select__option', option.value === value ? 'is-selected' : '',
              option.hint ? 'has-hint' : ''].filter(Boolean).join(' ')}
            onClick={() => {
              onChange(option.value)
              setOpen(false)
              if (menuPortal) rootRef.current?.querySelector('button')?.focus({ preventScroll: true })
            }}>
            <span className="ai-price-sync-select__option-label">{option.label}</span>
            {option.hint ? <span className="ai-price-sync-select__option-hint">{option.hint}</span> : null}
          </button>
          {onOptionInfo && option.infoLabel ? (
            <button type="button" role="menuitem" className="ai-price-sync-select__option-info"
              aria-label={option.infoLabel} title={option.infoLabel}
              onClick={event => {
                event.stopPropagation()
                setOpen(false)
                onOptionInfo(option.value)
              }}><IconInfo /></button>
          ) : null}
        </li>
      ))}
    </ul>
  ) : null
  return (
    <div
      className={['ai-price-sync-select', className].filter(Boolean).join(' ')}
      ref={rootRef}
    >
      {hideLabel ? null : (
        <span className="ai-price-sync-select__label">{label}</span>
      )}

      <button
        type="button"
        id={id}
        className={['ai-price-sync-select__trigger', open ? 'is-open' : '']
          .filter(Boolean)
          .join(' ')}
        aria-haspopup={hasInfoActions ? 'menu' : 'listbox'}
        aria-expanded={open}
        aria-controls={listId}
        aria-label={label}
        title={title}
        disabled={disabled}
        onClick={() => setOpen(!open)}
        onKeyDown={event => {
          if (event.key==='ArrowDown'||event.key==='ArrowUp') {
            event.preventDefault()
            setOpen(true)
            requestAnimationFrame(()=>menuRef.current?.querySelector<HTMLButtonElement>('[aria-selected="true"], [role="option"]')?.focus())
          }
        }}
      >
        <span className="ai-price-sync-select__value">{selectedLabel}</span>
        <span className="ai-price-sync-select__chevron" aria-hidden>
          <IconChevron />
        </span>
      </button>

      {menuPortal ? (open ? createPortal(<div className={`ai-price-sync-select ai-price-sync-select--portal ${className.split(/\s+/).filter(name => name !== 'console-form-select--down').join(' ')}`}>{menu}</div>, rootRef.current?.closest('dialog') ?? document.body) : null) : menu}
    </div>
  )
}
