import { useEffect, useState } from 'react'
import { useAuthStore } from '@/stores/authStore'
import { useTranslation } from 'react-i18next'
import { fetchActivityDetail, fetchActivityFilters, fetchActivityPage } from '../services/activityService'
import type { ActivityEvent, ActivityFilterOptions, ActivityPageResult, ActivityQuery, ActivityScope } from '../types/activity'

type ReadState<T> = { key: string; context: string; data: T | null; error: unknown; status: 'loading' | 'ready' | 'error' }
function useActivityRead<T>(requestKey: string, enabled: boolean, load: (signal: AbortSignal) => Promise<T>, retentionKey = requestKey) {
  const token = useAuthStore(state => state.accessToken)
  const userId = useAuthStore(state => state.user?.id)
  const [generation, setGeneration] = useState(0)
  const { i18n } = useTranslation()
  const context = JSON.stringify([retentionKey, token, userId, i18n.language])
  const key = JSON.stringify([
    requestKey,
    token,
    userId,
    i18n.language,
    generation,
  ])
  const [state, setState] = useState<ReadState<T> | null>(null)
  useEffect(() => {
    if (!enabled) return
    let current = true
    const controller = new AbortController()
    setState(previous => ({ key, context, data: previous?.context === context ? previous.data : null, error: null, status: 'loading' }))
    load(controller.signal).then(data => {
      if (current && !controller.signal.aborted) setState({ key, context, data, error: null, status: 'ready' })
    }).catch(error => {
      if (current && !controller.signal.aborted) setState({ key, context, data: null, error, status: 'error' })
    })
    return () => { current = false; controller.abort() }
    // The key describes every request parameter and auth identity. A result from
    // any other key is hidden immediately, before effect cleanup runs.
  }, [key, enabled])
  const result = enabled && state?.key === key ? state : null
  return {
    data: result?.status === 'ready' ? result.data : null,
    previousData: enabled && state?.context === context && state.status !== 'error' ? state.data : null,
    error: result?.error ?? null,
    status: !enabled ? 'idle' as const : result?.status ?? 'loading' as const,
    retry: () => setGeneration(value => value + 1),
  }
}
export function useActivityPage(query: ActivityQuery, enabled = true) {
  const { page: _page, pageSize: _pageSize, ...filters } = query
  return useActivityRead<ActivityPageResult>(JSON.stringify(query), enabled && (query.scopeKind !== 'company' || Boolean(query.scopeId)), signal => fetchActivityPage(query, signal), JSON.stringify(filters))
}
export function useActivityFilters(scope: ActivityScope) {
  return useActivityRead<ActivityFilterOptions>('filters:' + JSON.stringify(scope), scope.scopeKind !== 'company' || Boolean(scope.scopeId), signal => fetchActivityFilters(scope, signal))
}
export function useActivityDetail(scope: ActivityScope, id: string) {
  return useActivityRead<ActivityEvent>('detail:' + JSON.stringify([scope, id]), Boolean(id), signal => fetchActivityDetail(scope, id, signal))
}
