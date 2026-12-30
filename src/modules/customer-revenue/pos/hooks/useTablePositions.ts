import { subscribeOrderUpdates } from '../services/orderLive'
import { posOwnerPath } from '../services/posCatalogService'
import { useEffect, useRef, useState, type PointerEvent, type CSSProperties } from 'react'
import type { PosCatalogContext } from '../services/posCatalogService'
import { fetchTablePositions, saveTablePositions } from '../services/tableService'

import { fitFloorPlan, floorDragPoint, floorTileSize } from '../services/floorPlanGeometry'

type Point = { x: number; y: number }
export function useTablePositions(catalog: PosCatalogContext, count: number, aspect = 16 / 9, size = floorTileSize, preserveAspect = false, editing = false) {
  const area = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLElement>(null)
  const [available, setAvailable] = useState({ width: 1, height: 1 })
  const [positions, setPositions] = useState<Record<string, Point>>({})
  const savedPositions = useRef<Record<string, Point>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const savingRef = useRef(false)
  useEffect(() => {
    if (editing) return
    const controller = new AbortController()
    setLoading(true); setLoadFailed(false)
    fetchTablePositions(catalog, controller.signal).then(rows => {
      if (!controller.signal.aborted) {
        const loaded = Object.fromEntries(rows.map(row => [String(row.id), { x: row.x, y: row.y }]))
        savedPositions.current = loaded
        setPositions(loaded)
      }
    }).catch(() => { if (!controller.signal.aborted) setLoadFailed(true) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [catalog, revision, editing])
  useEffect(() => {
    if (editing) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = subscribeOrderUpdates(posOwnerPath(catalog) + '/orders/live', () => {
      clearTimeout(timer)
      timer = setTimeout(() => setRevision(value => value + 1), 150)
    }, () => {}, 'tables.layout.changed')
    return () => { stop(); clearTimeout(timer) }
  }, [catalog, editing])
  const drag = useRef<{ id: string; pointer: number; startX: number; startY: number; left: number; top: number; original: Record<string, Point> } | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)
  useEffect(() => {
    const element = viewport.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      setAvailable(current => current.width === entry.contentRect.width && current.height === entry.contentRect.height
        ? current : { width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  })
  const { width, height, columns, scale } = fitFloorPlan(available.width, available.height, aspect, count, size, preserveAspect)
  function position(id: string, index: number): CSSProperties {
    const point = positions[id]
    return { width: size, height: size, left: point ? point.x * Math.max(0, width - size) : (index % columns) * (size + 16), top: Math.max(0, Math.min(height - size, point ? point.y : Math.floor(index / columns) * (size + 16))) }
  }
  function save(next: Record<string, Point>) {
    setPositions(next)
  }
  return {
    area, viewport, width, height, scale, position, saveFailed, loading, saving, loadFailed,
    retry: () => setRevision(value => value + 1),
    async persist() {
      if (savingRef.current || loading || loadFailed) return false
      savingRef.current = true; setSaving(true); setSaveFailed(false)
      try {
        await saveTablePositions(catalog, Object.entries(positions).map(([id, point]) => ({ id: Number(id), ...point })))
        savedPositions.current = positions
        return true
      } catch { setSaveFailed(true); return false }
      finally { savingRef.current = false; setSaving(false) }
    },
    reset: () => {
      drag.current = null
      setSaveFailed(false)
      save(savedPositions.current)
    },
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
      const point = floorDragPoint(current.left, current.top, event.clientX - current.startX, event.clientY - current.startY, scale, height, size)
      setPositions(old => ({ ...old, [current.id]: point }))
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
      const top = Math.max(0, Math.min(height - size, Number(current.top) + dy))
      save({ ...positions, [id]: { x: width > size ? left / (width - size) : 0, y: top } })
    },
  }
}
