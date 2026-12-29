import { useEffect, useState } from 'react'
import { posOwnerKey, type PosCatalogContext } from '../services/posCatalogService'

export const tableSizeOptions = [60, 80, 100, 120, 150, 200]
const changeEvent = 'pos-table-size-change'

export function useTableSize(catalog: PosCatalogContext) {
  const key = `pos-table-size:${posOwnerKey(catalog)}:${catalog.catalogId}`
  function read() {
    try {
      const value = Number(localStorage.getItem(key))
      return tableSizeOptions.includes(value) ? value : 100
    } catch { return 100 }
  }
  const [percent, setPercent] = useState(read)
  const [saveFailed, setSaveFailed] = useState(false)
  useEffect(() => {
    const update = () => setPercent(read())
    update()
    window.addEventListener('storage', update)
    window.addEventListener(changeEvent, update)
    return () => {
      window.removeEventListener('storage', update)
      window.removeEventListener(changeEvent, update)
    }
  }, [key])
  function change(value: number) {
    if (!tableSizeOptions.includes(value)) return
    try {
      localStorage.setItem(key, String(value))
      setPercent(value)
      setSaveFailed(false)
      window.dispatchEvent(new Event(changeEvent))
    } catch { setSaveFailed(true) }
  }
  return { percent, change, saveFailed }
}
