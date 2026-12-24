import { useEffect, useRef, useState, type PointerEvent, type CSSProperties } from 'react'
import type { PosCatalogContext } from '../services/posCatalogService'
import { fetchTablePositions, saveTablePositions } from '../services/tableService'

type Point = { x: number; y: number }
const size = 164
export function useTablePositions(catalog: PosCatalogContext, count: number) {
  const area = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(800)
  const [positions, setPositions] = useState<Record<string, Point>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const savingRef = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setLoadFailed(false)
    fetchTablePositions(catalog, controller.signal).then(rows => {
      if (!controller.signal.aborted) setPositions(Object.fromEntries(rows.map(row => [String(row.id), { x: row.x, y: row.y }])))
    }).catch(() => { if (!controller.signal.aborted) setLoadFailed(true) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [catalog, revision])
  const drag = useRef<{ id: string; pointer: number; startX: number; startY: number; left: number; top: number; original: Record<string, Point> } | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)
  useEffect(() => {
    if (!area.current) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(area.current)
    return () => observer.disconnect()
  })
  const columns = Math.max(1, Math.floor(width / (size + 16)))
  const height = Math.max(640, Math.ceil(count / columns) * 180, ...Object.values(positions).map(point => point.y + size + 40))
  function position(id: string, index: number): CSSProperties {
    const point = positions[id]
    return { left: point ? point.x * Math.max(0, width - size) : (index % columns) * (size + 16), top: point ? point.y : Math.floor(index / columns) * 180 }
  }
  function save(next: Record<string, Point>) {
    setPositions(next)
  }
  return {
    area, height, position, saveFailed, loading, saving, loadFailed,
    retry: () => setRevision(value => value + 1),
    async persist() {
      if (savingRef.current || loading || loadFailed) return false
      savingRef.current = true; setSaving(true); setSaveFailed(false)
      try {
        await saveTablePositions(catalog, Object.entries(positions).map(([id, point]) => ({ id: Number(id), ...point })))
        return true
      } catch { setSaveFailed(true); return false }
      finally { savingRef.current = false; setSaving(false) }
    },
    reset: () => save({}),
    start(event: PointerEvent<HTMLDivElement>, id: string) {
      if (event.button !== 0) return
      event.preventDefault()
      const element = event.currentTarget
      drag.current = { id, pointer: event.pointerId, startX: event.clientX, startY: event.clientY, left: element.offsetLeft, top: element.offsetTop, original: positions }
      element.setPointerCapture(event.pointerId)
    },
    move(event: PointerEvent<HTMLDivElement>) {
      const current = drag.current
      if (!current || current.pointer !== event.pointerId) return
      const left = Math.max(0, Math.min(width - size, current.left + event.clientX - current.startX))
      const top = Math.max(0, Math.min(Math.min(height - size, 10000), current.top + event.clientY - current.startY))
      setPositions(old => ({ ...old, [current.id]: { x: width > size ? left / (width - size) : 0, y: top } }))
    },
    end(event: PointerEvent<HTMLDivElement>, cancel = false) {
      if (!drag.current || drag.current.pointer !== event.pointerId) return
      if (cancel) setPositions(drag.current.original)
      else save(positions)
      drag.current = null
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    },
    nudge(id: string, index: number, dx: number, dy: number) {
      const current = position(id, index)
      const left = Math.max(0, Math.min(width - size, Number(current.left) + dx))
      const top = Math.max(0, Math.min(10000, Number(current.top) + dy))
      save({ ...positions, [id]: { x: width > size ? left / (width - size) : 0, y: top } })
    },
  }
}
