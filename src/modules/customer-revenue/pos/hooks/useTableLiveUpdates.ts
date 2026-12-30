import { useEffect, useRef } from 'react'
import { subscribeOrderUpdates } from '../services/orderLive'
import { posOwnerPath, type PosCatalogContext } from '../services/posCatalogService'

export function useTableLiveUpdates(catalog: PosCatalogContext, refresh: () => void, eventName = 'tables.changed', paused = false) {
  const callback = useRef(refresh)
  callback.current = refresh
  useEffect(() => {
    if (paused) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = subscribeOrderUpdates(posOwnerPath(catalog) + '/orders/live', () => {
      clearTimeout(timer)
      timer = setTimeout(() => callback.current(), 150)
    }, () => {}, eventName)
    return () => { stop(); clearTimeout(timer) }
  }, [catalog, eventName, paused])
}
