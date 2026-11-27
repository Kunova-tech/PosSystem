import { delay, http, HttpResponse } from 'msw'

type ActiveRequest = {
  token: string
  companyId: string
  agentId: string
  cancelled: boolean
}

const active = new Map<string, ActiveRequest>()

function enabled() {
  return import.meta.env.DEV &&
    import.meta.env.VITE_AI_MCP_CHAT_PREVIEW === 'true' &&
    import.meta.env.VITE_AI_TOOL_CHAT_PREVIEW !== 'true' &&
    import.meta.env.VITE_AI_TOOL_CHAT_LOCAL_SIMULATION !== 'true'
}

function error(message: string, status: number) {
  return HttpResponse.json({ message }, { status })
}

function identity(request: Request) {
  const token = request.headers.get('Authorization') ?? ''
  const requestId = request.headers.get('X-AI-Tool-Request-Id') ?? ''

  if (!/^Bearer \S+$/.test(token)) return null
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(requestId)) return null

  return { token, requestId }
}

async function readBody(request: Request) {
  const value: unknown = await request.json()
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid request')
  }
  return value as Record<string, unknown>
}

export const mcpChatPreviewHandlers = [
  http.post('/api/ai/chat/messages/mcp/agent', async ({ request }) => {
    if (!enabled()) return error('MCP chat preview is disabled.', 503)

    const caller = identity(request)
    if (!caller) return error('Authentication and request ID are required.', 401)

    let body: Record<string, unknown>
    try {
      body = await readBody(request)
    } catch {
      return error('Invalid MCP preview request.', 400)
    }

    // 第一版使用固定模拟范围，不代表真实数据库授权。
    if (
      body.companyId !== 'company-j1' ||
      body.agentId !== '4115e177-5d14-4b54-b6c5-7105609f3166'
    ) {
      return error('Preview Agent or company is not allowed.', 403)
    }

    if (
      typeof body.providerId !== 'string' || !body.providerId.trim() ||
      typeof body.modelId !== 'string' || !body.modelId.trim() ||
      !Array.isArray(body.messages) || !body.messages.length
    ) {
      return error('Invalid MCP preview request.', 400)
    }

    const messages = body.messages as unknown[]
    const lastUser = [...messages].reverse().find(value =>
      typeof value === 'object' && value !== null &&
      'role' in value && value.role === 'user'
    )
    const prompt = lastUser && typeof lastUser === 'object' &&
      'content' in lastUser ? lastUser.content : undefined

    if (prompt === 'mcp-denied') {
      return error('Preview: MCP tool authorization denied.', 403)
    }

    if (
      prompt !== 'Calculate 2 + 3.' &&
      prompt !== 'mcp-failure'
    ) {
      return error('Preview supports: Calculate 2 + 3.', 400)
    }

    if (active.has(caller.requestId)) {
      return error('Request ID is already active.', 409)
    }

    const state: ActiveRequest = {
      token: caller.token,
      companyId: body.companyId,
      agentId: body.agentId,
      cancelled: false,
    }

    active.set(caller.requestId, state)

    try {
      // 留出时间，让浏览器可以测试停止。
      await delay(2000)

      if (state.cancelled) {
        return error('MCP preview request cancelled.', 499)
      }

      if (prompt === 'mcp-failure') {
        return error('Preview: MCP tool failed. No retry was made.', 502)
      }

      return HttpResponse.json({
        modelId: body.modelId,
        reply: '[MCP Preview] The answer is 5.',
      })
    } finally {
      if (active.get(caller.requestId) === state) {
        active.delete(caller.requestId)
      }
    }
  }),
]

export async function cancelMcpPreview(
  request: Request,
): Promise<Response> {
  if (!enabled()) return error('MCP chat preview is disabled.', 503)

  const caller = identity(request)
  if (!caller) return error('Authentication and request ID are required.', 401)

  let body: Record<string, unknown>
  try {
    body = await readBody(request)
  } catch {
    return error('Invalid cancellation request.', 400)
  }

  const state = active.get(caller.requestId)

  if (
    !state ||
    state.token !== caller.token ||
    state.companyId !== body.companyId ||
    state.agentId !== body.agentId
  ) {
    return error('No active preview request was found.', 404)
  }

  state.cancelled = true

  return HttpResponse.json(
    { message: 'MCP preview cancellation accepted.' },
    { status: 202 },
  )
}