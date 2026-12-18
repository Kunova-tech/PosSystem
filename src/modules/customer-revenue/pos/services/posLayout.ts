import { useEffect, useState } from 'react'
import { posOwnerKey, type PosCatalogContext } from './posCatalogService'
export type PosLayout = { fontSize: number; columns: number; rows: number; categoryPosition: 'top' | 'left' | 'right'; categoryDisplay: 'image' | 'text'; side: 'left' | 'right'; display: 'image' | 'text'; descriptions: boolean }
export const defaultLayout: PosLayout = { fontSize: 14, columns: 4, rows: 4, categoryPosition: 'top', categoryDisplay: 'image', side: 'right', display: 'image', descriptions: true }
export function validGridDimension(value: number) { return Number.isInteger(value) && value >= 1 && value <= 20 }
export function layoutKey(catalog: PosCatalogContext) { return `pos-layout:${posOwnerKey(catalog)}:${catalog.catalogId}` }
export function readLayout(key: string): PosLayout {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null')
    if (value && ['left','right'].includes(value.side) && ['image','text'].includes(value.display) && typeof value.descriptions === 'boolean') {
      const columns = value.columns ?? value.size
      const rows = value.rows ?? value.size
      if (!validGridDimension(columns) || !validGridDimension(rows)) return defaultLayout
      return { fontSize: [10,12,14,16,18,20].includes(value.fontSize) ? value.fontSize : defaultLayout.fontSize, columns, rows, side: value.side, display: value.display, descriptions: value.descriptions,
        categoryPosition: ['top','left','right'].includes(value.categoryPosition) ? value.categoryPosition : 'top',
        categoryDisplay: ['image','text'].includes(value.categoryDisplay) ? value.categoryDisplay : 'image' }
    }
  } catch { /* Use defaults when storage is unavailable or invalid. */ }
  return defaultLayout
}
export function usePosLayout(catalog: PosCatalogContext) {
  const key = layoutKey(catalog)
  const [layout, setLayout] = useState(() => readLayout(key))
  useEffect(() => {
    setLayout(readLayout(key))
    const update = () => setLayout(readLayout(key))
    window.addEventListener('storage', update)
    window.addEventListener('pos-layout-change', update)
    return () => { window.removeEventListener('storage', update); window.removeEventListener('pos-layout-change', update) }
  }, [key])
  return layout
}
