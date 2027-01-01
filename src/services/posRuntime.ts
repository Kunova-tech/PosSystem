/** Standalone POS uses its own server session, independent of the management login. */
export const isPosRuntime = () => /^\/pos(?:\/|$)/.test(window.location.pathname)
export function posRuntimePath(path: string) {
  return isPosRuntime() && /^\/api\/(companies|groups|pos-catalogs)\//.test(path) ? path.replace('/api/', '/api/pos-runtime/') : path
}
let currentUserId: () => string | undefined = () => undefined
export function runtimeCashierId() {
  return isPosRuntime() ? currentUserId() : undefined
}
export function installPosRuntimeFetch(userId: () => string | undefined) {
  currentUserId = userId
  const original = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href)
    if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/')) return original(input, init)
    url.pathname = posRuntimePath(url.pathname)
    const request = new Request(url, input instanceof Request ? input : undefined)
    const headers = new Headers(init?.headers ?? request.headers)
    if (/^\/api\/pos-runtime\/(companies|groups)\/\d+\/payments(?:\/|$)/.test(url.pathname)) {
      // Cookies can change when another tab signs in.
      headers.set('X-POS-Expected-Cashier', runtimeCashierId() ?? 'signed-out')
    }
    const csrf = document.cookie.split(';').map(value => value.trim()).find(value => value.startsWith('pos_csrf='))?.slice('pos_csrf='.length)
    if (csrf) headers.set('X-POS-CSRF', decodeURIComponent(csrf))
    const response = await original(request, { ...init, credentials: 'include', headers })
    if (response.status === 401 && (url.pathname.startsWith('/api/pos-runtime/') || url.pathname === '/api/pos-entry/session')) window.dispatchEvent(new Event('pos-session-expired'))
    return response
  }
}
