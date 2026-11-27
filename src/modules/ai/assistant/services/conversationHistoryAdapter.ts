import type {
  AssistantThread,
  AssistantTurn,
  ThreadGroup,
} from '../types/assistant'

import type {
  Conversation,
  ConversationTurn,
  ConversationTurnStatus,
} from './conversationService'

function historyGroup(updatedAt: string, now: Date): ThreadGroup {
    const updated = new Date(updatedAt)

    if (updated.toDateString() === now.toDateString()) {
        return 'today'
    }

    const yesterday = new Date(now)
    yesterday.setDate(yesterday.getDate() - 1)

    return updated.toDateString() === yesterday.toDateString()
        ? 'yesterday'
        : 'earlier'
}

export function conversationToThread(
    conversation: Conversation,
    companyId: string,
    ownerId: string,
    fallbackTitle: string,
    now = new Date(),
): AssistantThread {
    if (typeof companyId !== 'string' ||
        typeof ownerId !== 'string' ||
        !/^[A-Za-z0-9_-]{1,64}$/.test(companyId) ||
        !/^[A-Za-z0-9_-]{1,64}$/.test(ownerId)) {
        throw new Error('A valid conversation owner is required.')
    }

    return {
        id: conversation.id,
        conversationId: conversation.id,
        historyOwnerId: ownerId,
        historyLoaded: false,
        title: conversation.title?.trim()
            ? conversation.title
            : fallbackTitle,
        group: historyGroup(conversation.updatedAt, now),
        updatedAt: conversation.updatedAt,
        companyId,
        agentId: conversation.agentId ?? 'auto',
        providerId: conversation.providerId,
        modelId: conversation.modelId,
        configurationLockedAt: conversation.configurationLockedAt,
        turns: [],
    }
}

export function mergeConversationPage(
  current: AssistantThread[],
  conversations: Conversation[],
  companyId: string,
  ownerId: string,
  fallbackTitle: string,
  now = new Date(),
): AssistantThread[] {
  const existing = new Map(
    current
      .filter(thread =>
        thread.companyId === companyId &&
        thread.historyOwnerId === ownerId &&
        thread.conversationId !== undefined,
      )
      .map(thread => [thread.conversationId!, thread]),
  )

  const incomingIds = new Set(
    conversations.map(conversation => conversation.id),
  )

  const incoming = conversations.map(conversation => {
    const mapped = conversationToThread(
      conversation, companyId, ownerId, fallbackTitle, now,
    )
    const previous = existing.get(conversation.id)

    if (!previous) return mapped

    const updatedAt =
      Date.parse(previous.updatedAt) > Date.parse(mapped.updatedAt)
        ? previous.updatedAt
        : mapped.updatedAt

    return {
      ...mapped,
      id: previous.id,
      title: conversation.title?.trim()
        ? conversation.title
        : previous.title || fallbackTitle,
      updatedAt,
      group: historyGroup(updatedAt, now),
      turns: previous.turns,
      historyLoaded: previous.historyLoaded ?? false,
      pinned: previous.pinned,
      ...(previous.configurationLockedAt
        ? {
            providerId: previous.providerId,
            modelId: previous.modelId,
            agentId: previous.agentId,
            configurationLockedAt: previous.configurationLockedAt,
          }
        : {}),
    }
  })

  const remaining = current.filter(thread =>
    !(
      thread.companyId === companyId &&
      thread.historyOwnerId === ownerId &&
      thread.conversationId !== undefined &&
      incomingIds.has(thread.conversationId)
    ),
  )

  return [...incoming, ...remaining].sort((left, right) => {
    const leftTime = Date.parse(left.updatedAt) || 0
    const rightTime = Date.parse(right.updatedAt) || 0

    return rightTime - leftTime ||
      (right.conversationId ?? right.id)
        .localeCompare(left.conversationId ?? left.id)
  })
}

export type SavedTurnLabels = Record<
  Exclude<ConversationTurnStatus, 'SUCCEEDED'>,
  string
>

export function restoreTurnPage(
  newestFirst: ConversationTurn[],
  labels: SavedTurnLabels,
): AssistantTurn[] {
  return newestFirst.map(turn => ({
    id: turn.id,
    requestId: turn.requestId,
    question: turn.question,
    status: turn.status,
    restored: true,
    kind: 'chat' as const,
    answer: {
      lead: turn.answer?.lead ??
        (turn.status === 'SUCCEEDED' ? '' : labels[turn.status]),
      facts: [],
      tail: '',
      model: turn.answer?.model,
      toolCalls: turn.answer?.toolCalls ?? [],
      cites: [],
      // Compatibility placeholders; restored records must not display
      // these as measured retrieval statistics or latency.
      trace: { scanned: 0, matched: 0, seconds: 0 },
    },
    sources: [],
  })).reverse()
}

export function buildConversationContext(
  turns: AssistantTurn[],
  formatAnswer: (turn: AssistantTurn) => string,
  maxTurns = 40,
): {
  role: 'user' | 'assistant'
  content: string
}[] {
  if (!Number.isSafeInteger(maxTurns) ||
    maxTurns < 1 ||
    maxTurns > 49) {
    throw new Error('Invalid conversation context limit.')
  }

  return turns
    .filter(turn =>
      turn.status === undefined || turn.status === 'SUCCEEDED',
    )
    .slice(-maxTurns)
    .flatMap(turn => [
      { role: 'user' as const, content: turn.question },
      { role: 'assistant' as const, content: formatAnswer(turn) },
    ])
}