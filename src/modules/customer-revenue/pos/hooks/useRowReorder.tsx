import { useRef, useState, type DragEvent, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import './useRowReorder.css'

type Drop = { index: number; edge: 'before' | 'after' }

function destination(from: number, at: Drop) {
  // Removing the source shifts every later insertion point one place left.
  const gap = at.index + (at.edge === 'after' ? 1 : 0)
  return gap > from ? gap - 1 : gap
}

function targetAt(row: HTMLElement, index: number, y: number): Drop {
  const bounds = row.getBoundingClientRect()
  return { index, edge: y < bounds.top + bounds.height / 2 ? 'before' : 'after' }
}

export function useRowReorder<T>(rows: T[], disabled: boolean, onChange: (rows: T[]) => void) {
  const { t } = useTranslation()
  const source = useRef<number | null>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  const [target, setTarget] = useState<Drop | null>(null)
  const enabled = !disabled && rows.length > 1

  function start(index: number) {
    source.current = index
    setTarget(null)
    setDragging(index)
  }

  function clear() {
    source.current = null
    setDragging(null)
    setTarget(null)
  }

  function move(from: number, to: number) {
    if (!enabled || from === to || to < 0 || to >= rows.length) return
    const next = rows.slice()
    const [row] = next.splice(from, 1)
    next.splice(to, 0, row)
    onChange(next)
  }

  function drop(at: Drop | null) {
    const from = source.current
    clear()
    if (from === null || !at) return
    move(from, destination(from, at))
  }

  function preview(at: Drop | null) {
    const from = source.current
    const next = enabled && from !== null && at && destination(from, at) !== from ? at : null
    setTarget(previous => previous?.index === next?.index && previous?.edge === next?.edge ? previous : next)
  }

  function rowProps(index: number) {
    return {
      'data-sort-row': index,
      'data-dragging': (enabled && dragging === index) || undefined,
      'data-drop-edge': enabled && target?.index === index ? target.edge : undefined,
      onDragOver(event: DragEvent<HTMLDivElement>) {
        if (!enabled || source.current === null) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        preview(targetAt(event.currentTarget, index, event.clientY))
      },
      onDragLeave(event: DragEvent<HTMLDivElement>) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setTarget(previous => previous?.index === index ? null : previous)
        }
      },
      onDrop(event: DragEvent<HTMLDivElement>) {
        if (source.current === null) return
        event.preventDefault()
        drop(targetAt(event.currentTarget, index, event.clientY))
      },
    }
  }

  function touchTarget(event: PointerEvent<HTMLButtonElement>) {
    const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-sort-row]')
    if (!row || row.parentElement !== event.currentTarget.closest('[data-sort-row]')?.parentElement) return null
    return targetAt(row, Number(row.dataset.sortRow), event.clientY)
  }

  function handle(index: number, name: string) {
    return <span className="pos-categories__category pos-row-grip">
      <button type="button" className="pos-categories__drag-handle" draggable={enabled} disabled={!enabled}
        title={t('pos.dragRow')} aria-label={t('pos.reorderName', { name })} aria-keyshortcuts="ArrowUp ArrowDown"
        onKeyDown={event => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
          event.preventDefault()
          move(index, index + (event.key === 'ArrowUp' ? -1 : 1))
        }}
        onDragStart={event => {
          if (!enabled || source.current !== null) { event.preventDefault(); return }
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('application/x-pos-row', String(index))
          start(index)
        }}
        onDragEnd={clear}
        onPointerDown={event => {
          if (!enabled || event.pointerType === 'mouse' || !event.isPrimary) return
          event.currentTarget.setPointerCapture(event.pointerId)
          start(index)
        }}
        onPointerMove={event => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) preview(touchTarget(event))
        }}
        onPointerUp={event => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) drop(touchTarget(event))
        }}
        onPointerCancel={event => { if (event.pointerType !== 'mouse') clear() }}
        onLostPointerCapture={event => { if (event.pointerType !== 'mouse') clear() }}>
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
          <circle cx="8" cy="5" r="1.6" /><circle cx="16" cy="5" r="1.6" />
          <circle cx="8" cy="12" r="1.6" /><circle cx="16" cy="12" r="1.6" />
          <circle cx="8" cy="19" r="1.6" /><circle cx="16" cy="19" r="1.6" />
        </svg>
      </button>
    </span>
  }

  return { rowProps, handle }
}
