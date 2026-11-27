import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react'

import { useAuthStore } from '@/stores/authStore'
import { useCompanyStore } from '@/stores/companyStore'
import type { AssistantThread } from '../types/assistant'
import { fetchConversations } from '../services/conversationService'
import { mergeConversationPage } from '../services/conversationHistoryAdapter'

type Input = {
  enabled: boolean
  ready: boolean
  companyId: string
  ownerId: string | null
  fallbackTitle: string
  setThreads: Dispatch<SetStateAction<AssistantThread[]>>
}

export function useServerConversationHistory({
  enabled,
  ready,
  companyId,
  ownerId,
  fallbackTitle,
  setThreads,
}: Input) {
  const [page, setPage] = useState(0)
  const [hasNext, setHasNext] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sessionToken = useAuthStore(state => state.accessToken)

  const requestRef = useRef<AbortController | null>(null)
  const epochRef = useRef(0)
  const retryPageRef = useRef(1)

  const loadPage = useCallback(async (nextPage: number) => {
    if (!enabled || !ready || !ownerId || !sessionToken || requestRef.current) return

    const controller = new AbortController()
    requestRef.current = controller
    const epoch = ++epochRef.current
    retryPageRef.current = nextPage

    const isCurrent = () =>
      !controller.signal.aborted &&
      epochRef.current === epoch &&
      useCompanyStore.getState().companyId === companyId &&
      useAuthStore.getState().user?.id === ownerId &&
      useAuthStore.getState().accessToken === sessionToken

    setLoading(true)
    setError(null)

    try {
      const result = await fetchConversations(
        companyId,
        nextPage,
        25,
        controller.signal,
      )

      if (!isCurrent()) return

      setThreads(current => isCurrent()
        ? mergeConversationPage(
            current,
            result.items,
            companyId,
            ownerId,
            fallbackTitle,
          )
        : current,
      )

      setPage(result.page)
      setHasNext(result.hasNext)
    } catch (failure) {
      if (!isCurrent()) return

      if (!(failure instanceof Error && failure.name === 'AbortError')) {
        setError(failure instanceof Error
          ? failure.message
          : 'Unable to load chat history.')
      }
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null
        if (isCurrent()) setLoading(false)
      }
    }
  }, [
    enabled, ready, companyId, ownerId, sessionToken, fallbackTitle, setThreads,
  ])

  useEffect(() => {
    epochRef.current++
    requestRef.current?.abort()
    requestRef.current = null
    setPage(0)
    setHasNext(false)
    setLoading(false)
    setError(null)
    retryPageRef.current = 1

    void loadPage(1)

    return () => {
      epochRef.current++
      requestRef.current?.abort()
      requestRef.current = null
    }
  }, [loadPage])

  return {
    page,
    hasNext,
    loading,
    error,
    reload: () => { void loadPage(1) },
    retry: () => { void loadPage(retryPageRef.current) },
    loadMore: () => {
      if (hasNext && !loading && !error) void loadPage(page + 1)
    },
  }
}
