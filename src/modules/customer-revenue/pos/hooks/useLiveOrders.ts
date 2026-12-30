import { useEffect, useRef, useState } from 'react'
import { subscribeOrderUpdates } from '../services/orderLive'
import { fetchOrders, type SavedOrder } from '../services/orderService'
import { posOwnerPath, type PosCatalogContext } from '../services/posCatalogService'
import type { PaymentReceipt } from '../services/paymentSubmission'

/** Keep saved orders current without reloading the menu or touching local drafts. */
export function useLiveOrders(catalog: PosCatalogContext, reload: number, loadOrders = fetchOrders) {
  const [orders, setOrders] = useState<SavedOrder[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const loaded = useRef(false)
  const refreshSoon = useRef<(() => void) | null>(null)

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
      void loadOrders(catalog, request.signal).then(rows => {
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
    refreshSoon.current = () => schedule(150)
    const stop = subscribeOrderUpdates(posOwnerPath(catalog) + '/orders/live', refreshSoon.current, () => {})
    return () => {
      stopped = true
      refreshSoon.current = null
      stop()
      controller?.abort()
      clearTimeout(refresh)
    }
  }, [catalog, reload, loadOrders])

  function refreshAfterPayment(receipt: PaymentReceipt) {
    // Invalidate any pre-commit response before applying the verified receipt.
    refreshSoon.current?.()
    const paid = new Set(receipt.units.map(unit => unit.id))
    setOrders(current => current.flatMap(order => {
      const units = order.units.filter(unit => !paid.has(unit.id))
      if (units.length === order.units.length) return [order]
      return units.length ? [{ ...order, units }] : []
    }))
  }

  return { orders, setOrders, refreshAfterPayment, loading, error: failed && !loaded.current }
}
