import type { AssistantThread } from '../types/assistant'

export function isThreadInScope(
  thread: AssistantThread,
  companyId: string,
  ownerId: string | null,
): boolean {
  return thread.companyId === companyId &&
    (thread.conversationId === undefined ||
      (ownerId !== null && thread.historyOwnerId === ownerId))
}

export function sameReplyScope(
  expectedCompany: string,
  expectedOwner: string | null,
  currentCompany: string,
  currentOwner: string | null,
): boolean {
  return expectedCompany === currentCompany && expectedOwner === currentOwner
}
