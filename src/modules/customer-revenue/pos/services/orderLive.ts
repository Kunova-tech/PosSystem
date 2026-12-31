export type OrderLiveState = 'connecting' | 'connected' | 'reconnecting'

export function subscribeOrderUpdates(path: string, onChange: () => void, onState: (state: OrderLiveState) => void, events: string | readonly string[] = 'orders.changed') {
  const eventNames = typeof events === 'string' ? [events] : events
  let stopped = false
  let socket: WebSocket | null = null
  let retry: ReturnType<typeof setTimeout> | undefined
  let handshake: ReturnType<typeof setTimeout> | undefined
  let heartbeat: ReturnType<typeof setInterval> | undefined
  let attempts = 0

  function clearConnectionTimers() { clearTimeout(handshake); clearInterval(heartbeat) }
  function reconnect() {
    if (stopped) return
    clearConnectionTimers()
    onState('reconnecting')
    clearTimeout(retry)
    retry = setTimeout(connect, Math.min(15000, 1000 * 2 ** Math.min(attempts++, 4)))
  }
  function connect() {
    if (stopped) return
    const url = new URL(/^\/pos(?:\/|$)/.test(window.location.pathname) ? path.replace('/api/', '/api/pos-runtime/') : path, window.location.href)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    let current: WebSocket
    try { current = new WebSocket(url.href) } catch { reconnect(); return }
    socket = current
    let lastMessage = Date.now()
    handshake = setTimeout(() => current.close(), 10000)
    current.onopen = () => {
      if (stopped || socket !== current) return
      clearTimeout(handshake)
      attempts = 0
      lastMessage = Date.now()
      onState('connected')
      // Reconcile on every connection, including changes missed while offline.
      onChange()
      heartbeat = setInterval(() => {
        if (Date.now() - lastMessage > 45000) { current.close(); return }
        if (current.readyState === WebSocket.OPEN) current.send('ping')
      }, 15000)
    }
    current.onmessage = event => {
      if (stopped || socket !== current) return
      lastMessage = Date.now()
      if (eventNames.includes(event.data)) onChange()
    }
    current.onerror = () => current.close()
    current.onclose = () => { if (socket === current) reconnect() }
  }
  function resume() {
    if (stopped) return
    clearTimeout(retry)
    clearConnectionTimers()
    if (socket) { socket.onclose = null; socket.close(); socket = null }
    connect()
  }
  function onVisibility() { if (document.visibilityState === 'visible') resume() }
  onState('connecting')
  connect()
  window.addEventListener('online', resume)
  document.addEventListener('visibilitychange', onVisibility)
  return () => {
    stopped = true
    clearTimeout(retry)
    clearConnectionTimers()
    window.removeEventListener('online', resume)
    document.removeEventListener('visibilitychange', onVisibility)
    if (socket) { socket.onclose = null; socket.close(); socket = null }
  }
}
