import { apiRequest } from '@/services/httpClient'
import { useAuthStore } from '@/stores/authStore'
import type { ToolInvocation } from './toolChatService'

export const conversationHistoryEnabled =
    import.meta.env.VITE_AI_BACKEND_MODE?.trim() === 'main' &&
    import.meta.env.VITE_AI_CHAT_HISTORY_ENABLED === 'true'

const endpoint = '/api/ai/chat/conversations'

const conversationIdPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export type Conversation = {
    id: string
    title: string | null
    createdAt: string
    updatedAt: string
    providerId: string | null
    modelId: string | null
    agentId: string | null
    configurationLockedAt: string | null
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' &&
        value !== null &&
        !Array.isArray(value)
}

function isUtcTime(value: unknown): value is string {
    return typeof value === 'string' &&
        value.endsWith('Z') &&
        Number.isFinite(Date.parse(value))
}

function isNullableString(value: unknown): value is string | null {
    return value === null || typeof value === 'string'
}

function readConversation(value: unknown): Conversation {
    if (!isObject(value) ||
        typeof value.id !== 'string' ||
        !conversationIdPattern.test(value.id) ||
        !isNullableString(value.title) ||
        !isUtcTime(value.createdAt) ||
        !isUtcTime(value.updatedAt) ||
        !isNullableString(value.providerId) ||
        !isNullableString(value.modelId) ||
        !isNullableString(value.agentId) ||
        !(value.configurationLockedAt === null ||
            isUtcTime(value.configurationLockedAt))) {
        throw new Error('Invalid conversation response.')
    }

    const unconfigured =
        value.providerId === null &&
        value.modelId === null &&
        value.agentId === null &&
        value.configurationLockedAt === null

    const configured =
        typeof value.providerId === 'string' &&
        value.providerId.trim().length > 0 &&
        typeof value.modelId === 'string' &&
        value.modelId.trim().length > 0 &&
        (value.agentId === null ||
            (typeof value.agentId === 'string' &&
                value.agentId.trim().length > 0))

    if (!unconfigured && !configured) {
        throw new Error('Invalid conversation configuration.')
    }

    return {
        id: value.id,
        title: value.title,
        createdAt: value.createdAt,
        updatedAt: value.updatedAt,
        providerId: value.providerId,
        modelId: value.modelId,
        agentId: value.agentId,
        configurationLockedAt: value.configurationLockedAt,
    }
}

function requireCompany(companyId: string): void {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(companyId)) {
        throw new Error('Select a valid company.')
    }
}

function requireConversation(conversationId: string): void {
    if (!conversationIdPattern.test(conversationId)) {
        throw new Error('Select a valid conversation.')
    }
}

function requireSession(): string {
    const token = useAuthStore.getState().accessToken

    if (!token?.trim()) {
        throw new Error('Sign in before loading chat history.')
    }

    return token
}

function checkCurrentSession(
    token: string,
    signal: AbortSignal,
): void {
    signal.throwIfAborted()

    if (useAuthStore.getState().accessToken !== token) {
        throw new DOMException('Session changed.', 'AbortError')
    }
}

export async function createConversation(
    companyId: string,
    signal: AbortSignal,
): Promise<Conversation> {
    signal.throwIfAborted()
    requireCompany(companyId)
    const token = requireSession()

    const response = await apiRequest<unknown>(endpoint, {
        method: 'POST',
        body: { companyId },
        auth: true,
        skipRefresh: true,
        cache: 'no-store',
        signal,
    })

    checkCurrentSession(token, signal)
    return readConversation(response)
}

export async function fetchConversation(
    companyId: string,
    conversationId: string,
    signal: AbortSignal,
): Promise<Conversation> {
    signal.throwIfAborted()
    requireCompany(companyId)
    requireConversation(conversationId)
    const token = requireSession()

    const query = new URLSearchParams({ companyId })
    const response = await apiRequest<unknown>(
        `${endpoint}/${encodeURIComponent(conversationId)}?${query}`,
        {
            auth: true,
            skipRefresh: true,
            cache: 'no-store',
            signal,
        },
    )

    checkCurrentSession(token, signal)
    const conversation = readConversation(response)

    if (conversation.id !== conversationId) {
        throw new Error('Conversation response does not match the request.')
    }

    return conversation
}

export type HistoryPage<T> = {
    items: T[]
    page: number
    pageSize: number
    hasNext: boolean
}

function requirePagination(page: number, pageSize: number): void {
    if (!Number.isSafeInteger(page) ||
        !Number.isSafeInteger(pageSize) ||
        page < 1 ||
        pageSize < 1 ||
        pageSize > 100 ||
        (page - 1) * pageSize > 2_147_483_647) {
        throw new Error('Invalid chat history pagination.')
    }
}

function readPage<T>(
    value: unknown,
    page: number,
    pageSize: number,
    readItem: (item: unknown) => T,
): HistoryPage<T> {
    if (!isObject(value) ||
        !Array.isArray(value.items) ||
        value.page !== page ||
        value.pageSize !== pageSize ||
        typeof value.hasNext !== 'boolean' ||
        value.items.length > pageSize ||
        (value.hasNext && value.items.length !== pageSize)) {
        throw new Error('Invalid chat history page response.')
    }

    return {
        items: value.items.map(readItem),
        page,
        pageSize,
        hasNext: value.hasNext,
    }
}

export async function fetchConversations(
    companyId: string,
    page: number,
    pageSize: number,
    signal: AbortSignal,
): Promise<HistoryPage<Conversation>> {
    signal.throwIfAborted()
    requireCompany(companyId)
    requirePagination(page, pageSize)
    const token = requireSession()

    const query = new URLSearchParams({
        companyId,
        page: String(page),
        pageSize: String(pageSize),
    })

    const response = await apiRequest<unknown>(
        `${endpoint}?${query}`,
        {
            auth: true,
            skipRefresh: true,
            cache: 'no-store',
            signal,
        },
    )

    checkCurrentSession(token, signal)

    const result = readPage(
        response, page, pageSize, readConversation,
    )

    const ids = new Set(result.items.map(item => item.id))
    if (ids.size !== result.items.length) {
        throw new Error('Duplicate conversations in page response.')
    }

    return result
}

const turnStatuses = [
    'RUNNING',
    'WAITING_CONFIRMATION',
    'SUCCEEDED',
    'FAILED',
    'CANCELLED',
    'TIMED_OUT',
] as const

export type ConversationTurnStatus = typeof turnStatuses[number]

export type SavedTurnAnswer = {
    lead: string
    model: string
    toolCalls: ToolInvocation[]
}

export type ConversationTurn = {
    id: string
    requestId: string
    question: string
    answer: SavedTurnAnswer | null
    status: ConversationTurnStatus
    errorCode: string | null
    createdAt: string
    updatedAt: string
    finishedAt: string | null
}

function readSavedAnswer(value: unknown): SavedTurnAnswer {
    if (!isObject(value) ||
        typeof value.lead !== 'string' ||
        typeof value.model !== 'string' ||
        !value.model.trim() ||
        !Array.isArray(value.toolCalls)) {
        throw new Error('Invalid saved chat answer.')
    }

    const toolCalls: ToolInvocation[] = value.toolCalls.map(item => {
        if (!isObject(item) ||
            typeof item.toolCallId !== 'string' || !item.toolCallId.trim() ||
            typeof item.functionName !== 'string' || !item.functionName.trim() ||
            typeof item.name !== 'string' || !item.name.trim() ||
            (item.source !== 'tool' && item.source !== 'mcp') ||
            typeof item.success !== 'boolean' ||
            !(item.errorCode === null ||
                (typeof item.errorCode === 'string' &&
                    /^[A-Za-z0-9_-]{1,64}$/.test(item.errorCode)))) {
            throw new Error('Invalid saved tool summary.')
        }

        return {
            toolCallId: item.toolCallId,
            functionName: item.functionName,
            name: item.name,
            source: item.source,
            success: item.success,
            errorCode: item.errorCode,
        }
    })

    return { lead: value.lead, model: value.model, toolCalls }
}

function readTurn(value: unknown): ConversationTurn {
    if (!isObject(value) ||
        typeof value.id !== 'string' ||
        !conversationIdPattern.test(value.id) ||
        typeof value.requestId !== 'string' ||
        !/^[A-Za-z0-9_-]{1,64}$/.test(value.requestId) ||
        typeof value.question !== 'string' || !value.question.trim() ||
        !turnStatuses.some(status => status === value.status) ||
        !isUtcTime(value.createdAt) ||
        !isUtcTime(value.updatedAt) ||
        !(value.finishedAt === null || isUtcTime(value.finishedAt)) ||
        !(value.errorCode === null ||
            (typeof value.errorCode === 'string' &&
                /^[A-Za-z0-9_-]{1,64}$/.test(value.errorCode)))) {
        throw new Error('Invalid saved chat turn.')
    }

    const status = value.status as ConversationTurnStatus
    const pending = status === 'RUNNING' ||
        status === 'WAITING_CONFIRMATION'

    if (pending !== (value.finishedAt === null) ||
        ((pending || status === 'SUCCEEDED') && value.errorCode !== null) ||
        (status === 'SUCCEEDED' && value.answer === null)) {
        throw new Error('Invalid saved chat turn state.')
    }

    return {
        id: value.id,
        requestId: value.requestId,
        question: value.question,
        answer: value.answer === null ? null : readSavedAnswer(value.answer),
        status,
        errorCode: value.errorCode,
        createdAt: value.createdAt,
        updatedAt: value.updatedAt,
        finishedAt: value.finishedAt,
    }
}

export async function fetchConversationTurns(
    companyId: string,
    conversationId: string,
    page: number,
    pageSize: number,
    signal: AbortSignal,
    newestFirst = false,
): Promise<HistoryPage<ConversationTurn>> {
    signal.throwIfAborted()
    requireCompany(companyId)
    requireConversation(conversationId)
    requirePagination(page, pageSize)

    if (typeof newestFirst !== 'boolean') {
        throw new Error('Invalid turn ordering.')
    }

    const token = requireSession()

    const query = new URLSearchParams({
        companyId,
        page: String(page),
        pageSize: String(pageSize),
        ...(newestFirst ? { newestFirst: 'true' } : {}),
    })

    const response = await apiRequest<unknown>(
        `${endpoint}/${encodeURIComponent(conversationId)}/turns?${query}`,
        {
            auth: true,
            skipRefresh: true,
            cache: 'no-store',
            signal,
        },
    )

    checkCurrentSession(token, signal)
    const result = readPage(response, page, pageSize, readTurn)

    if (new Set(result.items.map(item => item.id)).size !== result.items.length) {
        throw new Error('Duplicate turns in page response.')
    }

    return result
}
