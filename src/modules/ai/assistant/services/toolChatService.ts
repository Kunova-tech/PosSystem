import { useAuthStore } from '@/stores/authStore'
import type { ChatStreamInput } from './chatStreamService'
import { createChatRequestError } from './chatRequestError'

const endpoint = '/api/ai/chat/messages/tools'
export const ASSISTANT_REQUEST_SCOPE = '__assistant__'

export type AgentTool = { functionName: string; name: string; source: 'tool' | 'mcp' }
export type ToolInvocation = AgentTool & { toolCallId: string; success: boolean; errorCode: string | null }

function readTools(value: unknown): AgentTool[] {
  if (!Array.isArray(value) || value.some(item => !item ||
    typeof item.functionName !== 'string' || typeof item.name !== 'string' ||
    !['tool', 'mcp'].includes(item.source))) throw new Error('Invalid Agent tool catalog.')
  return value
}

export async function fetchAgentTools(companyId: string, agentId: string | undefined, signal: AbortSignal): Promise<AgentTool[]> {
  signal.throwIfAborted()
  const path = agentId ? `/api/ai/chat/agent-tools?${new URLSearchParams({ companyId, agentId })}`
    : `/api/ai/chat/assistant-tools?${new URLSearchParams({ companyId })}`
  const response = await fetch(path, {
    credentials: 'include', cache: 'no-store', headers: headers('catalog'), signal,
  })
  const body = await readResponse(response)
  signal.throwIfAborted()
  return readTools(body)
}

export async function sendAgentChat(input: ChatStreamInput, agentId: string | undefined, requestId: string,
  signal: AbortSignal, onTools?: (calls: ToolInvocation[]) => void): Promise<string> {
  signal.throwIfAborted()
  if (input.conversationId !== undefined) {
    const validConversation =
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
        .test(input.conversationId)

    if (!validConversation) {
      throw new Error('Select a valid conversation.')
    }

    if (typeof input.question !== 'string' || !input.question.trim()) {
      throw new Error('Original question is required for chat history.')
    }
  }
  const response = await fetch(agentId ? '/api/ai/chat/messages/agent' : '/api/ai/chat/messages/assistant', {
    method: 'POST', credentials: 'include', headers: headers(requestId), signal,
    body: JSON.stringify({
      companyId: input.companyId, ...(agentId ? { agentId } : { temperature: input.temperature }),
      providerId: input.providerId, modelId: input.modelId, messages: input.messages,
      ...(input.conversationId !== undefined
        ? {
          conversationId: input.conversationId,
          question: input.question,
        }
        : {}),
    }),
  })
  if (!response.ok) {
    const error = await response.json()
    signal.throwIfAborted()
    if (error?.requestId === requestId && Array.isArray(error.toolCalls)) {
      const calls = readTools(error.toolCalls) as ToolInvocation[]
      if (calls.every(call => typeof call.toolCallId === 'string' && typeof call.success === 'boolean')) onTools?.(calls)
    }
    if (agentId && response.status === 403 && error?.code === 'mcp_confirmation_required' &&
      error.requestId === requestId && typeof error.confirmationId === 'string' &&
      /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(error.confirmationId) &&
      typeof error.toolName === 'string' && error.toolName.trim() &&
      error.arguments && typeof error.arguments === 'object' && !Array.isArray(error.arguments)) {
      throw new McpConfirmationRequired({
        confirmationId: error.confirmationId, requestId, toolName: error.toolName, arguments: error.arguments,
      })
    }
    throw createChatRequestError(
      response.status,
      error,
      `Agent chat failed. HTTP status: ${response.status}`,
    )
  }
  return readAgentReply(response, input.modelId, requestId, signal, onTools)
}

async function readAgentReply(response: Response, modelId: string, requestId: string,
  signal: AbortSignal, onTools?: (calls: ToolInvocation[]) => void): Promise<string> {
  const body = await readResponse(response)
  signal.throwIfAborted()
  if (!body || typeof body !== 'object' || !('modelId' in body) || body.modelId !== modelId ||
    !('reply' in body) || typeof body.reply !== 'string' || !body.reply.trim() ||
    !('requestId' in body) || body.requestId !== requestId || !('toolCalls' in body)) {
    throw new Error('Invalid Agent chat reply.')
  }
  const calls = readTools(body.toolCalls) as ToolInvocation[]
  if (calls.some(call => typeof call.toolCallId !== 'string' || typeof call.success !== 'boolean')) {
    throw new Error('Invalid Agent tool execution record.')
  }
  onTools?.(calls)
  return body.reply
}

export async function confirmAgentMcp(companyId: string, modelId: string, confirmation: McpConfirmation,
  signal: AbortSignal, onTools?: (calls: ToolInvocation[]) => void): Promise<string> {
  signal.throwIfAborted()
  const query = new URLSearchParams({ companyId })
  const response = await fetch(
    `/api/ai/chat/mcp/confirmations/${encodeURIComponent(confirmation.confirmationId)}?${query}`,
    { method: 'POST', credentials: 'include', cache: 'no-store', headers: headers(confirmation.requestId), signal },
  )
  signal.throwIfAborted()
  return readAgentReply(response, modelId, confirmation.requestId, signal, onTools)
}

export async function discardAgentMcpConfirmation(companyId: string, confirmation: McpConfirmation): Promise<void> {
  const query = new URLSearchParams({ companyId })
  const response = await fetch(
    `/api/ai/chat/mcp/confirmations/${encodeURIComponent(confirmation.confirmationId)}?${query}`,
    { method: 'DELETE', credentials: 'include', headers: headers(confirmation.requestId), signal: AbortSignal.timeout(3000) },
  )
  if (!response.ok && response.status !== 404) throw new Error('Could not discard MCP confirmation.')
}

export type McpConfirmation = {
  confirmationId: string
  requestId: string
  toolName: string
  arguments: Record<string, unknown>
}

export class McpConfirmationRequired extends Error {
  readonly confirmation: McpConfirmation

  constructor(confirmation: McpConfirmation) {
    super('MCP tool execution requires confirmation.')
    this.confirmation = confirmation
  }
}

export function createMcpDecision(signal: AbortSignal) {
  let resolveDecision: (approved: boolean) => void = () => { }
  let settled = false
  const promise = new Promise<boolean>(resolve => { resolveDecision = resolve })
  const onAbort = () => decide(false)
  function decide(approved: boolean) {
    if (settled) return
    settled = true
    signal.removeEventListener('abort', onAbort)
    resolveDecision(approved && !signal.aborted)
  }
  if (signal.aborted) onAbort()
  else signal.addEventListener('abort', onAbort, { once: true })
  return { promise, decide }
}

function headers(requestId: string, localToken?: string): HeadersInit {
  if (!requestId.trim()) throw new Error('Tool chat request ID is required.')
  const token = localToken ?? useAuthStore.getState().accessToken
  if (!token) throw new Error('Sign in before using tool chat.')
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
    'X-AI-Tool-Request-Id': requestId,
  }
}

async function readResponse(response: Response): Promise<unknown> {
  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new Error(`Invalid tool chat response. HTTP status: ${response.status}`)
  }
  if (!response.ok) {
    throw createChatRequestError(
      response.status,
      body,
      `Tool chat failed. HTTP status: ${response.status}`,
    )
  }
  return body
}

async function sendAuthorizedToolChat(
  endpoint: string,
  input: ChatStreamInput,
  agentId: string,
  requestId: string,
  signal: AbortSignal,
  localToken?: string,
): Promise<string> {
  signal.throwIfAborted()
  if (!agentId.trim()) throw new Error('Select an Agent for tool chat.')
  const response = await fetch(endpoint, {
    method: 'POST',
    credentials: localToken ? 'omit' : 'include',
    headers: headers(requestId, localToken),
    signal,
    body: JSON.stringify({ ...input, agentId }),
  })
  signal.throwIfAborted()
  const body = await readResponse(response)
  signal.throwIfAborted()
  if (typeof body !== 'object' || body === null ||
    !('modelId' in body) || body.modelId !== input.modelId ||
    !('reply' in body) || typeof body.reply !== 'string' || !body.reply.trim()) {
    throw new Error('Invalid tool chat reply.')
  }
  return body.reply
}

export function sendToolChat(
  input: ChatStreamInput,
  agentId: string,
  requestId: string,
  signal: AbortSignal,
): Promise<string> {
  return sendAuthorizedToolChat(
    endpoint,
    input,
    agentId,
    requestId,
    signal,
  )
}

export function sendMcpChat(
  input: ChatStreamInput,
  agentId: string,
  requestId: string,
  signal: AbortSignal,
  localToken?: string,
): Promise<string> {
  // 明确发送字段，不允许额外运行时字段混入请求。
  // Agent 参数由服务端读取，不发送 temperature。
  const request: ChatStreamInput = {
    companyId: input.companyId,
    providerId: input.providerId,
    modelId: input.modelId,
    messages: input.messages,
  }

  return sendAuthorizedToolChat(
    '/api/ai/chat/messages/mcp/agent',
    request,
    agentId,
    requestId,
    signal,
    localToken,
  )
}

export async function cancelToolChat(
  companyId: string,
  agentId: string,
  requestId: string,
  localToken?: string,
): Promise<void> {
  const response = await fetch(`${endpoint}/cancel`, {
    method: 'POST',
    credentials: localToken ? 'omit' : 'include',
    headers: headers(requestId, localToken),
    keepalive: true,
    signal: AbortSignal.timeout(3000),
    body: JSON.stringify({ companyId, agentId }),
  })
  await readResponse(response)
}
