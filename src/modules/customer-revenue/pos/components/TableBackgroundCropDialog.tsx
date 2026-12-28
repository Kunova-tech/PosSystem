import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { backgroundCrop } from '../services/backgroundCrop'

type Source = { src: string; width: number; height: number }
export function TableBackgroundCropDialog({ source, error, busy, onSave, onCancel }: {
  source: Source; error: string; busy: boolean; onSave: (value: string) => Promise<boolean>; onCancel: () => void
}) {
  const { t } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const photo = useRef<HTMLImageElement>(null)
  const [screen, setScreen] = useState(() => {
    let chromeHeight = 176
    try {
      const saved = JSON.parse(sessionStorage.getItem('pos-table-viewport') || 'null')
      if (saved && Number.isFinite(saved.chromeHeight) && saved.chromeHeight >= 0) chromeHeight = saved.chromeHeight
    } catch { /* Use the default table header and footer allowance. */ }
    const viewport = document.querySelector('.waiter-demo--tables > .waiter-tables')?.getBoundingClientRect()
    return { width: Math.round(viewport?.width || window.innerWidth), height: Math.max(1, Math.round(viewport?.height || window.innerHeight - chromeHeight)) }
  })
  const aspect = screen.width / screen.height
  const [zoom, setZoom] = useState(1)
  const [center, setCenter] = useState({ x: .5, y: .5 })
  const [exportError, setExportError] = useState(false)
  const crop = backgroundCrop(source.width, source.height, aspect, zoom, center.x, center.y)
  const drag = useRef<{ id: number; x: number; y: number; cx: number; cy: number; ratioX: number; ratioY: number } | null>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const element = dialog.current
    element?.showModal()
    return () => { element?.close(); previous?.focus() }
  }, [])
  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    event.currentTarget.focus()
    const rect = event.currentTarget.getBoundingClientRect()
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY,
      cx: (crop.x + crop.width / 2) / source.width, cy: (crop.y + crop.height / 2) / source.height,
      ratioX: crop.width / rect.width / source.width, ratioY: crop.height / rect.height / source.height }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current
    if (!current || current.id !== event.pointerId) return
    const next = backgroundCrop(source.width, source.height, aspect, zoom,
      current.cx - (event.clientX - current.x) * current.ratioX,
      current.cy - (event.clientY - current.y) * current.ratioY)
    setCenter({ x: (next.x + next.width / 2) / source.width, y: (next.y + next.height / 2) / source.height })
  }
  function save() {
    if (!photo.current?.complete || !photo.current.naturalWidth) return
    try {
      const canvas = document.createElement('canvas')
      // Bound both dimensions to keep the locally saved image small.
      const scale = Math.min(1, 1920 / crop.width, 1920 / crop.height)
      canvas.width = Math.max(1, Math.round(crop.width * scale))
      canvas.height = Math.max(1, Math.round(crop.height * scale))
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas unavailable')
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      const sx = Math.max(0, crop.x)
      const sy = Math.max(0, crop.y)
      const sw = Math.min(source.width, crop.x + crop.width) - sx
      const sh = Math.min(source.height, crop.y + crop.height) - sy
      if (sw > 0 && sh > 0) context.drawImage(photo.current, sx, sy, sw, sh,
        (sx - crop.x) / crop.width * canvas.width, (sy - crop.y) / crop.height * canvas.height,
        sw / crop.width * canvas.width, sh / crop.height * canvas.height)
      onSave(canvas.toDataURL('image/jpeg', .85))
    } catch { setExportError(true) }
  }
  return <dialog ref={dialog} className="app-modal-template pos-background-crop" aria-labelledby="pos-background-crop-title" onCancel={event => { event.preventDefault(); if (!busy) onCancel() }}>
    <header><h2 id="pos-background-crop-title">{t('pos.backgroundCropTitle')}</h2><p id="pos-background-crop-hint">{t('pos.backgroundCropHint')}</p></header>
    <div className="pos-background-crop__body">
      <p className="pos-background-crop__ratio">{t('pos.backgroundCropScreen', screen)}</p>
      <div className="pos-background-crop__dimensions">
        <label>{t('pos.backgroundCropWidth')}<input type="number" min="1" max="10000" value={screen.width} onChange={event => { const width = Number(event.target.value); if (Number.isInteger(width) && width >= 1 && width <= 10000) setScreen(current => ({ ...current, width })) }} /></label>
        <span aria-hidden="true">×</span>
        <label>{t('pos.backgroundCropHeight')}<input type="number" min="1" max="10000" value={screen.height} onChange={event => { const height = Number(event.target.value); if (Number.isInteger(height) && height >= 1 && height <= 10000) setScreen(current => ({ ...current, height })) }} /></label>
      </div>
      <div className="pos-background-crop__preview" style={{ aspectRatio: aspect, width: `min(100%, ${48 * aspect}dvh)` }}
        tabIndex={0} role="group" aria-label={t('pos.backgroundCropPreview')} aria-describedby="pos-background-crop-hint"
        onPointerDown={start} onPointerMove={move} onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }} onLostPointerCapture={() => { drag.current = null }}
        onKeyDown={event => {
          const offsets: Record<string, [number, number]> = { ArrowLeft: [-.02, 0], ArrowRight: [.02, 0], ArrowUp: [0, -.02], ArrowDown: [0, .02] }
          const offset = offsets[event.key]
          if (!offset) return
          event.preventDefault()
          const next = backgroundCrop(source.width, source.height, aspect, zoom, (crop.x + crop.width / 2) / source.width + offset[0], (crop.y + crop.height / 2) / source.height + offset[1])
          setCenter({ x: (next.x + next.width / 2) / source.width, y: (next.y + next.height / 2) / source.height })
        }}>
        <img ref={photo} src={source.src} alt="" draggable={false} style={{ width: `${source.width / crop.width * 100}%`, height: `${source.height / crop.height * 100}%`, left: `${-crop.x / crop.width * 100}%`, top: `${-crop.y / crop.height * 100}%` }} />
        <span className="pos-background-crop__grid" aria-hidden="true" />
      </div>
      <label className="pos-background-crop__zoom">{t('pos.backgroundCropZoom')} <output>{Math.round(zoom * 100)}%</output>
        <input type="range" min="0.25" max="4" step="0.05" value={zoom} onChange={event => { setCenter({ x: (crop.x + crop.width / 2) / source.width, y: (crop.y + crop.height / 2) / source.height }); setZoom(Number(event.target.value)) }} />
      </label>
      {(error || exportError) && <p role="alert">{t(error || 'pos.backgroundCropFailed')}</p>}
    </div>
    <footer><Button disabled={busy} variant="secondary" onClick={() => { setZoom(1); setCenter({ x: .5, y: .5 }); setExportError(false) }}>{t('pos.backgroundCropReset')}</Button><Button disabled={busy} variant="secondary" onClick={onCancel}>{t('pos.cancel')}</Button><Button disabled={busy} onClick={save}>{t('pos.backgroundCropApply')}</Button></footer>
  </dialog>
}
