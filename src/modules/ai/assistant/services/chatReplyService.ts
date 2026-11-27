import {
  streamAssistantChat,
  type ChatStreamInput,
} from './chatStreamService'
import {
  sendToolChat,
  sendMcpChat,
  cancelToolChat,
  sendAgentChat,
  confirmAgentMcp,
  discardAgentMcpConfirmation,
  McpConfirmationRequired,
  type McpConfirmation,
  type ToolInvocation,
  ASSISTANT_REQUEST_SCOPE,
} from './toolChatService'

export const toolChatPreview =
  import.meta.env.DEV &&
  import.meta.env.VITE_AI_TOOL_CHAT_PREVIEW === 'true'

export const toolChatLocalSimulation =
  import.meta.env.DEV &&
  import.meta.env.VITE_AI_TOOL_CHAT_LOCAL_SIMULATION === 'true'

export const mcpChatPreview =
  import.meta.env.DEV &&
  import.meta.env.VITE_AI_MCP_CHAT_PREVIEW === 'true'

const mcpLocalTest =
  import.meta.env.DEV &&
  import.meta.env.VITE_AI_MCP_LOCAL_TEST === 'true'

export const mcpLocalSimulation =
  import.meta.env.DEV &&
  import.meta.env.VITE_AI_MCP_LOCAL_SIMULATION === 'true'

const mainBackend =
  import.meta.env.VITE_AI_BACKEND_MODE?.trim() === 'main'

export const unifiedAgentChat = mainBackend && import.meta.env.VITE_AI_AGENT_CHAT_ENABLED !== 'false'

const formalMcpChat =
  mainBackend &&
  import.meta.env.VITE_AI_MCP_CHAT_ENABLED === 'true'

const formalToolChat =
  mainBackend &&
  import.meta.env.VITE_AI_TOOL_CHAT_ENABLED === 'true'

function postMcpSimulation(
  path: '/api/local-mcp/chat' | '/api/local-mcp/cancel',
  requestId: string,
  body: object,
  signal: AbortSignal,
): Promise<Response> {
  return fetch(path, {
    method: 'POST',
    credentials: 'omit',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: 'Bearer simulated-token',
      'X-AI-Tool-Request-Id': requestId,
    },
    body: JSON.stringify(body),
    signal,
  })
}

async function cancelLocalSimulation(requestId: string): Promise<void> {
  // Cancellation may arrive before the chat request is registered.
  // Retry only cancellation notifications, never the chat itself.
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      const response = await fetch(
        '/api/ai/tool-chat-simulation/cancel',
        {
          method: 'POST',
          headers: {
            'X-AI-Simulation-Request-Id': requestId,
          },
          keepalive: true,
          signal: AbortSignal.timeout(1000),
        },
      )

      if (response.status === 202) return

      if (response.status !== 404) {
        console.warn(
          `Simulation cancellation was not accepted: ${response.status}`,
        )
        return
      }
    } catch {
      console.warn('Could not confirm cancellation of the Java simulation.')
      return
    }

    if (attempt < 9) {
      await new Promise(resolve => setTimeout(resolve, 100))
    }
  }

  // 404 can also mean the original request has already completed.
  console.info('No active Java simulation request was found for cancellation.')
}

export async function requestAssistantReply(
  input: ChatStreamInput,
  options: {
    signal: AbortSignal
    onText: (text: string) => void
    onTools?: (calls: ToolInvocation[]) => void
    onMcpConfirmation?: (confirmation: McpConfirmation, signal: AbortSignal) => Promise<boolean>
  },
  agentId?: string,
): Promise<string> {
  options.signal.throwIfAborted()
  const activeModes = [
    toolChatPreview,
    toolChatLocalSimulation,
    mcpChatPreview,
    mcpLocalTest,
    mcpLocalSimulation,
  ].filter(Boolean).length

  if (mainBackend && activeModes > 0) {
    throw new Error(
      'Main mode cannot use chat previews or local test identities.',
    )
  }

  if (activeModes > 1) {
    throw new Error('Enable only one tool chat simulation mode.')
  }

  if (!unifiedAgentChat && formalToolChat && formalMcpChat) {
    throw new Error('Enable only one formal Tools or MCP chat mode.')
  }

  if (unifiedAgentChat) {
    const requestId = crypto.randomUUID()
    let awaitingConfirmation = false
    const onAbort = () => {
      if (awaitingConfirmation) return
      void cancelToolChat(input.companyId, agentId ?? ASSISTANT_REQUEST_SCOPE, requestId).catch(() => {
        console.warn('Could not confirm Agent chat cancellation.')
      })
    }
    options.signal.addEventListener('abort', onAbort, { once: true })
    try {
      options.signal.throwIfAborted()
      let reply: string
      try {
        reply = await sendAgentChat(input, agentId, requestId, options.signal, options.onTools)
      } catch (error) {
        if (!(error instanceof McpConfirmationRequired) || !options.onMcpConfirmation) throw error
        awaitingConfirmation = true
        const approved = await options.onMcpConfirmation(error.confirmation, options.signal)
        options.signal.throwIfAborted()
        if (!approved) {
          void discardAgentMcpConfirmation(input.companyId, error.confirmation).catch(() => {
            console.warn('Could not discard MCP confirmation. It will expire.')
          })
          throw new DOMException('Tool execution cancelled', 'AbortError')
        }
        awaitingConfirmation = false
        reply = await confirmAgentMcp(input.companyId, input.modelId, error.confirmation, options.signal, options.onTools)
      }
      options.signal.throwIfAborted()
      options.onText(reply)
      return reply
    } finally {
      options.signal.removeEventListener('abort', onAbort)
    }
  }

  if (formalToolChat || formalMcpChat || toolChatPreview || mcpChatPreview || mcpLocalTest) {
    if (!agentId) throw new Error('Select an Agent for tool chat.')
    const localToken = mcpLocalTest ? import.meta.env.VITE_AI_MCP_LOCAL_TEST_TOKEN : undefined
    if (mcpLocalTest && !/^[A-Za-z0-9_-]{32,128}$/.test(localToken ?? '')) {
      throw new Error('Configure the local MCP test token before sending.')
    }
    const requestId = crypto.randomUUID()
    const onAbort = () => {
      void cancelToolChat(input.companyId, agentId, requestId, localToken).catch(() => {
        console.warn('Could not confirm tool chat cancellation.')
      })
    }
    options.signal.addEventListener('abort', onAbort, { once: true })
    try {
      options.signal.throwIfAborted()
      const reply = formalMcpChat || mcpChatPreview || mcpLocalTest
        ? await sendMcpChat(input, agentId, requestId, options.signal, localToken)
        : await sendToolChat(input, agentId, requestId, options.signal)
      options.signal.throwIfAborted()
      options.onText(reply)
      return reply
    } finally {
      options.signal.removeEventListener('abort', onAbort)
    }
  }

  if (mcpLocalSimulation) {
    if (!agentId) throw new Error('Select an Agent for MCP simulation.')
    return requestLocalMcpReply(input, options, agentId)
  }

  if (!toolChatPreview && !toolChatLocalSimulation && !mcpChatPreview) {
    return streamAssistantChat(input, options)
  }

  if (!agentId) {
    throw new Error('Select an Agent for the tool chat preview.')
  }

  const requestId = toolChatLocalSimulation
    ? crypto.randomUUID()
    : undefined

  const onAbort = () => {
    if (requestId) {
      void cancelLocalSimulation(requestId)
    }
  }

  if (requestId) {
    options.signal.addEventListener('abort', onAbort, { once: true })
  }

  try {
    options.signal.throwIfAborted()

    const response = await fetch(
      toolChatLocalSimulation
        ? '/api/ai/tool-chat-simulation'
        : '/api/ai/chat/messages/tools',
      {
        method: 'POST',
        signal: options.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(requestId
            ? { 'X-AI-Simulation-Request-Id': requestId }
            : {}),
        },
        body: JSON.stringify({
          ...input,
          agentId,
          ...(toolChatLocalSimulation
            ? {
              providerId: 'provider-test',
              modelId: 'test/model',
            }
            : {}),
        }),
      },
    )

    let body: unknown
    try {
      body = await response.json()
    } catch {
      options.signal.throwIfAborted()
      throw new Error(`Invalid tool chat response. HTTP status: ${response.status}`)
    }

    options.signal.throwIfAborted()

    if (
      typeof body !== 'object' ||
      body === null ||
      Array.isArray(body)
    ) {
      throw new Error('Invalid tool chat response.')
    }

    const result = body as Record<string, unknown>

    if (!response.ok) {
      throw new Error(
        typeof result.message === 'string'
          ? result.message
          : `Tool chat failed. HTTP status: ${response.status}`,
      )
    }

    if (
      result.modelId !== (
        toolChatLocalSimulation ? 'test/model' : input.modelId
      ) ||
      typeof result.reply !== 'string' ||
      !result.reply.trim()
    ) {
      throw new Error('Invalid tool chat reply.')
    }

    options.signal.throwIfAborted()
    const reply = toolChatLocalSimulation
      ? `[Local Java simulation] ${result.reply}`
      : result.reply

    options.onText(reply)

    return reply
  } finally {
    if (requestId) {
      options.signal.removeEventListener('abort', onAbort)
    }
  }
}

async function requestLocalMcpReply(
  input: ChatStreamInput,
  options: { signal: AbortSignal; onText: (text: string) => void },
  agentId: string,
): Promise<string> {
  const { signal, onText } = options
  const requestId = crypto.randomUUID()
  const scope = { companyId: input.companyId, agentId }

  const onAbort = () => {
    void postMcpSimulation(
      '/api/local-mcp/cancel',
      requestId,
      scope,
      AbortSignal.timeout(3000),
    ).then(response => {
      // 404 也可能表示原请求已结束并清理。
      if (response.status !== 202 && response.status !== 404) {
        console.warn(`MCP simulation cancellation returned ${response.status}.`)
      }
    }).catch(() => {
      console.warn('Could not confirm MCP simulation cancellation.')
    })
  }

  signal.throwIfAborted()
  signal.addEventListener('abort', onAbort, { once: true })

  try {
    const response = await postMcpSimulation(
      '/api/local-mcp/chat',
      requestId,
      {
        ...scope,
        providerId: 'provider-test',
        modelId: 'test/model',
        messages: input.messages,
      },
      signal,
    )

    signal.throwIfAborted()
    if (!response.ok) {
      throw new Error(`MCP simulation failed. HTTP status: ${response.status}`)
    }

    const body: unknown = await response.json()
    signal.throwIfAborted()

    if (
      !body || typeof body !== 'object' ||
      !('modelId' in body) || body.modelId !== 'test/model' ||
      !('reply' in body) || typeof body.reply !== 'string' || !body.reply.trim()
    ) {
      throw new Error('Invalid MCP simulation reply.')
    }

    onText(body.reply)
    return body.reply
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}
