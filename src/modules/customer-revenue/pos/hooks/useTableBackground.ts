import { useTableLiveUpdates } from './useTableLiveUpdates'
import type { BackgroundAdjustment, BackgroundSource } from '../components/TableBackgroundCropDialog'
import { useEffect, useState, type ChangeEvent } from 'react'
import { posOwnerKey, type PosCatalogContext } from '../services/posCatalogService'
import { fetchTableBackground, saveTableBackground, removeTableBackground } from '../services/tableBackgroundService'

export function useTableBackground(catalog: PosCatalogContext) {
  const key = `pos-table-background:${posOwnerKey(catalog)}:${catalog.catalogId}`
  const [image, setImage] = useState(() => {
    try { return localStorage.getItem(key) || '' } catch { return '' }
  })
  const [aspect, setAspect] = useState(16 / 9)
  useEffect(() => {
    if (!image) { setAspect(16 / 9); return }
    let active = true
    const photo = new Image()
    photo.onload = () => { if (active && photo.naturalHeight) setAspect(photo.naturalWidth / photo.naturalHeight) }
    photo.src = image
    return () => { active = false }
  }, [image])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [pending, setPending] = useState<BackgroundSource | null>(null)
  const [revision, setRevision] = useState(0)
  useTableLiveUpdates(catalog, () => { if (!busy) setRevision(value => value + 1) }, 'tables.background.changed', pending !== null)
  useEffect(() => {
    const controller = new AbortController()
    setBusy(true)
    setError('')
    setPending(null)
    const legacy = (() => { try { return localStorage.getItem(key) || '' } catch { return '' } })()
    setImage(legacy)
    void (async () => {
      try {
        const remote = await fetchTableBackground(catalog, controller.signal)
        if (controller.signal.aborted) return
        if (remote) {
          setImage(URL.createObjectURL(remote))
          try { localStorage.removeItem(key) } catch { /* Cloud copy is authoritative. */ }
        } else if (legacy) {
          // Migrate this browser's old background only when S3 has no image.
          await saveTableBackground(catalog, legacy, controller.signal)
          if (!controller.signal.aborted) {
            try { localStorage.removeItem(key) } catch { /* Upload succeeded. */ }
          }
        } else setImage('')
      } catch {
        // Backgrounds are optional: keep a legacy preview or the blank canvas when unavailable.
      } finally {
        if (!controller.signal.aborted) setBusy(false)
      }
    })()
    return () => controller.abort()
  }, [key, catalog, revision])
  useEffect(() => () => { if (image.startsWith('blob:')) URL.revokeObjectURL(image) }, [image])
  function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError('')
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      setError('pos.tableBackgroundInvalid')
      return
    }
    setBusy(true)
    const reader = new FileReader()
    reader.onload = () => {
      const value = String(reader.result)
      const preview = new Image()
      preview.onload = () => {
        setPending({ src: value, width: preview.naturalWidth, height: preview.naturalHeight })
        setBusy(false)
      }
      preview.onerror = () => { setError('pos.tableBackgroundInvalid'); setBusy(false) }
      preview.src = value
    }
    reader.onerror = () => { setError('pos.tableBackgroundInvalid'); setBusy(false) }
    reader.readAsDataURL(file)
  }

  function readAdjustment(): BackgroundAdjustment | undefined {
    try {
      const value = JSON.parse(localStorage.getItem(key + ':adjustment') || 'null')
      if (value && value.screen?.width >= 1 && value.screen?.height >= 1 && value.zoom >= .25 && value.zoom <= 4 && Number.isFinite(value.center?.x) && Number.isFinite(value.center?.y)) return value
    } catch { /* Older backgrounds have no saved adjustment. */ }
    return undefined
  }
  async function adjust() {
    if (busy || !image) return
    setError('')
    setBusy(true)
    try {
      const original = await fetchTableBackground(catalog, undefined, true)
      const src = original ? await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = reject
        reader.readAsDataURL(original)
      }) : image
      const preview = new Image()
      preview.onload = () => { setPending({ src, width: preview.naturalWidth, height: preview.naturalHeight, adjustment: readAdjustment() }); setBusy(false) }
      preview.onerror = () => { setError('pos.tableBackgroundInvalid'); setBusy(false) }
      preview.src = src
    } catch { setError('pos.tableBackgroundSaveFailed'); setBusy(false) }
  }

  async function saveCrop(value: string, adjustment: BackgroundAdjustment) {
    if (busy) return false
    setBusy(true)
    try {
      if (pending) await saveTableBackground(catalog, pending.src, undefined, true)
      await saveTableBackground(catalog, value)
      try { localStorage.setItem(key + ':adjustment', JSON.stringify(adjustment)) } catch { /* Saving the image remains available without browser storage. */ }
      setImage(value)
      setPending(null)
      setError('')
      try { localStorage.removeItem(key) } catch { /* Image is stored in S3. */ }
      return true
    } catch { setError('pos.tableBackgroundSaveFailed'); return false }
    finally { setBusy(false) }
  }

  async function remove() {
    if (busy) return
    setBusy(true)
    try {
      await removeTableBackground(catalog)
      try { localStorage.removeItem(key + ':adjustment') } catch { /* Optional adjustment cache. */ }
      setImage('')
      setError('')
      try { localStorage.removeItem(key) } catch { /* Cloud removal succeeded. */ }
    } catch { setError('pos.tableBackgroundSaveFailed') }
    finally { setBusy(false) }
  }
  const style = image ? { backgroundImage: `url(${JSON.stringify(image)})`, backgroundSize: 'contain', backgroundPosition: 'center', backgroundRepeat: 'no-repeat' } : undefined
  return { image, aspect, style, error, busy, upload, adjust, remove, pending, saveCrop, cancelCrop: () => { setPending(null); setError('') } }
}
