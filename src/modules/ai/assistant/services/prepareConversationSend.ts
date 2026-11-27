import {
  createConversation,
  fetchConversationTurns,
  type Conversation,
} from './conversationService'

type PrepareInput = {
  companyId: string
  conversationId?: string
  hasLocalTurns: boolean
  mode: 'append' | 'replace'
  signal: AbortSignal
  isCurrent: () => boolean
  onCreated: (conversation: Conversation) => void
}

export async function prepareConversationSend(input: PrepareInput): Promise<string> {
  const checkCurrent = () => {
    input.signal.throwIfAborted()
    if (!input.isCurrent()) {
      throw new DOMException('Conversation context changed.', 'AbortError')
    }
  }

  checkCurrent()
  if (input.mode === 'replace') {
    throw new Error('Regeneration for saved conversations is not connected yet.')
  }
  if (!input.conversationId && input.hasLocalTurns) {
    throw new Error('Start a new conversation to use server chat history.')
  }

  let id = input.conversationId
  if (!id) {
    const created = await createConversation(input.companyId, input.signal)
    checkCurrent()
    id = created.id
    // Keep the ID even if the following availability check fails.
    input.onCreated(created)
  }

  // Recheck on subsequent sends as well; an earlier failure must not bypass it.
  await fetchConversationTurns(input.companyId, id, 1, 1, input.signal)
  checkCurrent()
  return id
}
