import { observeTableRowFitting } from './tableRowFitting'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/** Local table pagination with the same automatic row fitting as the Core directory. */
export function useTablePagination<T>(items: T[], loading: boolean, resetKey: string) {
  const [pageSize, setPageSize] = useState(0)
  const [autoPageSize, setAutoPageSize] = useState(10)
  const [page, setPage] = useState(1)
  const tableRef = useRef<HTMLDivElement>(null)
  const measurement = useRef({ width: 0, height: 0 })
  const effectivePageSize = pageSize || autoPageSize
  const pageCount = Math.max(1, Math.ceil(items.length / effectivePageSize))
  const currentPage = Math.min(page, pageCount)

  useEffect(() => { setPage(1) }, [resetKey, effectivePageSize])
  useEffect(() => { setPage(current => Math.min(current, pageCount)) }, [pageCount])
  useEffect(() => { if (tableRef.current) tableRef.current.scrollTop = 0 }, [currentPage, effectivePageSize])
  useLayoutEffect(() => { measurement.current = { width: 0, height: 0 } }, [items])
  useLayoutEffect(() => {
    if (loading || !items.length || pageSize !== 0) return
    const container = tableRef.current
    if (!container) return
    return observeTableRowFitting(container, measurement.current,
      capacity => setAutoPageSize(current => current === capacity ? current : capacity))
  }, [loading, items, pageSize, currentPage, effectivePageSize, resetKey])

  return {
    tableRef,
    rows: items.slice((currentPage - 1) * effectivePageSize, currentPage * effectivePageSize),
    pagination: { total: items.length, pageSize, autoPageSize, effectivePageSize, currentPage, pageCount, onPageSizeChange: setPageSize, onPageChange: setPage },
  }
}
