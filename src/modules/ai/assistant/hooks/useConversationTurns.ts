import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react'

import { useAuthStore } from '@/stores/authStore'
import { useCompanyStore } from '@/stores/companyStore'
import type { AssistantThread } from '../types/assistant'
import {
  fetchConversation,
  fetchConversationTurns,
} from '../services/conversationService'
import {
  conversationToThread,
  restoreTurnPage,
  type SavedTurnLabels,
} from '../services/conversationHistoryAdapter'

type Input = {
  enabled: boolean
  ready: boolean
  paused: boolean
  companyId: string
  ownerId: string | null
  threadId: string | null
  conversationId?: string
  labels: SavedTurnLabels
  setThreads: Dispatch<SetStateAction<AssistantThread[]>>
}

export function useConversationTurns({
  enabled,
  ready,
  paused,
  companyId,
  ownerId,
  threadId,
  conversationId,
  labels,
  setThreads,
}: Input) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hasOlder, setHasOlder] = useState(false)
  const [reloadVersion, setReloadVersion] = useState(0)

  const epochRef = useRef(0)
  const labelsRef = useRef(labels)
  labelsRef.current = labels

  const token = useAuthStore(state => state.accessToken)

  useEffect(() => {
    const epoch = ++epochRef.current
    setLoading(false)
    setError(null)
    setHasOlder(false)

    if (!enabled || !ready || paused || !ownerId ||
      !threadId || !conversationId || !token) {
      return
    }

    const controller = new AbortController()

    const isCurrent = () =>
      !controller.signal.aborted &&
      epochRef.current === epoch &&
      useCompanyStore.getState().companyId === companyId &&
      useAuthStore.getState().user?.id === ownerId &&
      useAuthStore.getState().accessToken === token

    const matches = (thread: AssistantThread) =>
      thread.id === threadId &&
      thread.conversationId === conversationId &&
      thread.companyId === companyId &&
      thread.historyOwnerId === ownerId

    setLoading(true)
    setThreads(current => isCurrent()
      ? current.map(thread => matches(thread)
          ? { ...thread, historyLoaded: false }
          : thread)
      : current,
    )

    async function load() {
      try {
        const [metadata, page] = await Promise.all([
          fetchConversation(companyId, conversationId!, controller.signal),
          fetchConversationTurns(
            companyId,
            conversationId!,
            1,
            40,
            controller.signal,
            true,
          ),
        ])

        if (!isCurrent()) return

        const turns = restoreTurnPage(page.items, labelsRef.current)

        setThreads(current => isCurrent()
          ? current.map(thread => {
              if (!matches(thread)) return thread

              const mapped = conversationToThread(
                metadata, companyId, ownerId!, thread.title,
              )

              return {
                ...mapped,
                id: thread.id,
                pinned: thread.pinned,
                turns,
                historyLoaded: true,
              }
            })
          : current,
        )

        setHasOlder(page.hasNext)
      } catch (failure) {
        if (!isCurrent()) return

        if (!(failure instanceof Error && failure.name === 'AbortError')) {
          setError(failure instanceof Error
            ? failure.message
            : 'Unable to load saved conversation.')
        }
      } finally {
        if (isCurrent()) setLoading(false)
      }
    }

    void load()

    return () => {
      controller.abort()
      epochRef.current++
    }
  }, [
    enabled, ready, paused, companyId, ownerId,
    threadId, conversationId, token, reloadVersion, setThreads,
  ])

  return {
    loading,
    error,
    hasOlder,
    reload: () => setReloadVersion(value => value + 1),
  }
}