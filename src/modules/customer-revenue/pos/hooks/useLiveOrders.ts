import { useEffect, useRef, useState } from 'react'
import { subscribeOrderUpdates } from '../services/orderLive'
import { fetchOrders, type SavedOrder } from '../services/orderService'
import { posOwnerPath, type PosCatalogContext } from '../services/posCatalogService'

/** Keep saved orders current without reloading the menu or touching local drafts. */
export function useLiveOrders(catalog: PosCatalogContext, reload: number) {
  const [orders, setOrders] = useState<SavedOrder[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const loaded = useRef(false)

  useEffect(() => {
    let stopped = false
    let controller: AbortController | undefined
    let refresh: ReturnType<typeof setTimeout> | undefined

    function schedule(delay: number) {
      // Invalidate an older snapshot as soon as a newer change is announced.
      controller?.abort()
      clearTimeout(refresh)
      refresh = setTimeout(fetchLatest, delay)
    }
    function fetchLatest() {
      if (stopped) return
      controller?.abort()
      const request = new AbortController()
      controller = request
      void fetchOrders(catalog, request.signal).then(rows => {
        if (stopped || request.signal.aborted) return
        setOrders(rows)
        loaded.current = true
        setFailed(false)
      }).catch(() => {
        if (stopped || request.signal.aborted) return
        setFailed(true)
        refresh = setTimeout(fetchLatest, 5000)
      }).finally(() => {
        if (!stopped && !request.signal.aborted) setLoading(false)
      })
    }

    if (!loaded.current) setLoading(true)
    setFailed(false)
    fetchLatest()
    const stop = subscribeOrderUpdates(posOwnerPath(catalog) + '/orders/live', () => schedule(150), () => {})
    return () => {
      stopped = true
      stop()
      controller?.abort()
      clearTimeout(refresh)
    }
  }, [catalog, reload])

  return { orders, setOrders, loading, error: failed && !loaded.current }
}
