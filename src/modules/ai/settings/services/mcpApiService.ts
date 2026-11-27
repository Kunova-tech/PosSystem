import { apiRequest } from '@/services/httpClient'
import type { McpServer } from './mcpService'

export const MCP_READ_ONLY = true
export const MCP_CONFIG_EDIT_ENABLED = true
export const MCP_OPERATIONS_ENABLED = true
export const MCP_SERVER_STATE_ENABLED = true
export const MCP_TOOL_STATE_ENABLED = true

type StoredServer = {
  id: string
  companyId: string
  merchantId: string
  name: string
  description: string
  endpointUrl: string
  transport: string
  protocolVersion: string
  authType: 'none' | 'api_key'
  enabled: boolean
  timeoutSeconds: number
  connectionRevision: number
  verificationStatus: 'not_verified' | 'verified' | 'failed'
  verificationRevision: number | null
  version: number
}

type StoredTool = {
  id: string
  companyId: string
  serverId: string
  remoteName: string
  description: string
  inputSchema: Record<string, unknown>
  enabled: boolean
  available: boolean
  discoveredConnectionRevision: number
  version: number
}

function requireCompany(companyId: string) {
  if (typeof companyId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(companyId)) {
    throw new Error('Select a valid company.')
  }
}

function validVersion(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isSafeInteger(value)
    && value >= 0
}

function validateServer(row: StoredServer, companyId: string) {
  if (
    !row
    || row.companyId !== companyId
    || typeof row.id !== 'string'
    || !/^[A-Za-z0-9_-]{1,36}$/.test(row.id)
    || typeof row.merchantId !== 'string'
    || !/^[A-Za-z0-9_-]{1,64}$/.test(row.merchantId)
    || typeof row.name !== 'string'
    || !row.name.trim()
    || typeof row.description !== 'string'
    || typeof row.endpointUrl !== 'string'
    || !row.endpointUrl.trim()
    || !Number.isInteger(row.timeoutSeconds)
    || row.timeoutSeconds < 1
    || row.timeoutSeconds > 120
    || !['none', 'api_key'].includes(row.authType)
    || typeof row.enabled !== 'boolean'
    || row.transport !== 'streamable_http'
    || row.protocolVersion !== '2025-11-25'
    || !validVersion(row.version)
    || !validVersion(row.connectionRevision)
    || !['not_verified', 'verified', 'failed']
      .includes(row.verificationStatus)
    || (
      row.verificationRevision !== null
      && !validVersion(row.verificationRevision)
    )
  ) {
    throw new Error('Invalid stored MCP server response.')
  }

  if (
    row.verificationStatus === 'verified'
    && row.verificationRevision !== row.connectionRevision
  ) {
    throw new Error('MCP verification does not match the current connection.')
  }
}

function validateTool(
  row: StoredTool,
  companyId: string,
  serverId: string,
) {
  if (
    !row
    || row.companyId !== companyId
    || row.serverId !== serverId
    || typeof row.id !== 'string'
    || !/^[A-Za-z0-9_-]{1,36}$/.test(row.id)
    || typeof row.remoteName !== 'string'
    || !row.remoteName.trim()
    || typeof row.description !== 'string'
    || typeof row.enabled !== 'boolean'
    || typeof row.available !== 'boolean'
    || !validVersion(row.version)
    || !validVersion(row.discoveredConnectionRevision)
    || !row.inputSchema
    || typeof row.inputSchema !== 'object'
    || Array.isArray(row.inputSchema)
  ) {
    throw new Error('Invalid stored MCP tool response.')
  }
}

export async function fetchMcpTools(
  companyId: string,
  serverId: string,
): Promise<StoredTool[]> {
  requireCompany(companyId)

  if (typeof serverId !== 'string' || !/^[A-Za-z0-9_-]{1,36}$/.test(serverId)) {
    throw new Error('Invalid MCP server ID.')
  }

  const response = await apiRequest<{ items: StoredTool[] }>(
    `/api/ai/mcp/servers/${encodeURIComponent(serverId)}/tools`
    + `?companyId=${encodeURIComponent(companyId)}`,
    { auth: true, cache: 'no-store' },
  )

  if (!response || !Array.isArray(response.items)) {
    throw new Error('Invalid MCP catalog response.')
  }

  const ids = new Set<string>()
  const names = new Set<string>()

  for (const row of response.items) {
    validateTool(row, companyId, serverId)

    if (ids.has(row.id) || names.has(row.remoteName)) {
      throw new Error('Duplicate MCP tool response.')
    }

    ids.add(row.id)
    names.add(row.remoteName)
  }

  return response.items
}

function toServer(
  row: StoredServer,
  tools: StoredTool[],
): McpServer {
  const status: McpServer['status'] = !row.enabled
    ? 'disabled'
    : row.verificationStatus === 'verified'
      ? 'connected'
      : row.verificationStatus === 'failed'
        ? 'error'
        : 'not_verified'

  return {
    id: row.id,
    companyId: row.companyId,
    name: row.name,
    description: row.description,
    url: row.endpointUrl,
    auth: row.authType === 'api_key' ? 'API Key' : 'None',
    status,

    dataSource: 'database',
    version: row.version,
    connectionRevision: row.connectionRevision,
    verificationStatus: row.verificationStatus,
    timeoutSeconds: row.timeoutSeconds,

    // 后端当前没有提供这些统计字段，不生成演示数据。
    clientId: '',
    secret: '',
    latency: null,
    errors: 0,
    checkedAt: null,
    connectedAt: null,

    capabilities: tools.map(tool => ({
      id: tool.id,
      companyId: tool.companyId,
      serverId: tool.serverId,
      name: tool.remoteName,
      version: tool.version,

      inputSchema: tool.inputSchema,
      description: tool.description,
      configuredEnabled: tool.enabled,
      available: tool.available,
      discoveredConnectionRevision: tool.discoveredConnectionRevision,

      enabled: tool.enabled
        && tool.available
        && tool.discoveredConnectionRevision === row.connectionRevision,
    })),

    // Agent 绑定和活动记录尚未接入。
    agents: [],
    models: [],
    permissions: [],
    activity: [],
  }
}

export async function fetchMcpServers(
  companyId: string,
): Promise<McpServer[]> {
  requireCompany(companyId)

  const response = await apiRequest<{ items: StoredServer[] }>(
    `/api/ai/mcp/servers?companyId=${encodeURIComponent(companyId)}`,
    { auth: true, cache: 'no-store' },
  )

  if (!response || !Array.isArray(response.items)) {
    throw new Error('Invalid MCP server list response.')
  }

  const ids = new Set<string>()

  for (const row of response.items) {
    validateServer(row, companyId)

    if (ids.has(row.id)) {
      throw new Error('Duplicate MCP server response.')
    }

    ids.add(row.id)
  }

  return Promise.all(response.items.map(async row => {
    const tools = await fetchMcpTools(companyId, row.id)
    return toServer(row, tools)
  }))
}

export type SaveMcpServerInput = {
  name: string
  description: string
  endpointUrl: string
  authType: 'none' | 'api_key'
  apiKey?: string
  timeoutSeconds: number
}

type SavedServerResult = {
  id: string
  version: number
}

type VerificationResult = {
  serverId: string
  version: number
  verified: boolean
}

type DiscoveryResult = {
  serverId: string
  version: number
  added: number
  updated: number
  unavailable: number
}

type SavedToolResult = {
  id: string
  serverId: string
  version: number
}

function requireServerId(serverId: string) {
  if (
    typeof serverId !== 'string'
    || !/^[A-Za-z0-9_-]{1,36}$/.test(serverId)
  ) {
    throw new Error('Invalid MCP server ID.')
  }
}

function requireVersion(version: number) {
  if (!validVersion(version)) {
    throw new Error('Reload the MCP server before saving.')
  }
}

export async function createStoredMcpServer(
  companyId: string,
  input: SaveMcpServerInput,
): Promise<SavedServerResult> {
  requireCompany(companyId)

  return apiRequest<SavedServerResult>(
    '/api/ai/mcp/servers',
    {
      method: 'POST',
      auth: true,
      skipRefresh: true,
      body: { ...input, companyId },
    },
  )
}

export async function updateStoredMcpServer(
  companyId: string,
  serverId: string,
  version: number,
  input: SaveMcpServerInput,
): Promise<SavedServerResult> {
  requireCompany(companyId)
  requireServerId(serverId)
  requireVersion(version)

  return apiRequest<SavedServerResult>(
    `/api/ai/mcp/servers/${encodeURIComponent(serverId)}`,
    {
      method: 'PATCH',
      auth: true,
      skipRefresh: true,
      body: { ...input, companyId, version },
    },
  )
}

export async function verifyStoredMcpServer(
  companyId: string,
  serverId: string,
  version: number,
): Promise<VerificationResult> {
  requireCompany(companyId)
  requireServerId(serverId)
  requireVersion(version)

  return apiRequest<VerificationResult>(
    `/api/ai/mcp/servers/${encodeURIComponent(serverId)}/verify`,
    {
      method: 'POST',
      auth: true,
      skipRefresh: true,
      body: { companyId, version },
    },
  )
}

export async function discoverStoredMcpTools(
  companyId: string,
  serverId: string,
  version: number,
): Promise<DiscoveryResult> {
  requireCompany(companyId)
  requireServerId(serverId)
  requireVersion(version)

  return apiRequest<DiscoveryResult>(
    `/api/ai/mcp/servers/${encodeURIComponent(serverId)}/discover`,
    {
      method: 'POST',
      auth: true,
      skipRefresh: true,
      body: { companyId, version },
    },
  )
}

async function fetchStoredMcpRecord(
  companyId: string,
  serverId: string,
): Promise<StoredServer> {
  requireCompany(companyId)
  requireServerId(serverId)

  const row = await apiRequest<StoredServer>(
    `/api/ai/mcp/servers/${encodeURIComponent(serverId)}`
    + `?companyId=${encodeURIComponent(companyId)}`,
    { auth: true, cache: 'no-store' },
  )

  validateServer(row, companyId)

  if (row.id !== serverId) {
    throw new Error('MCP response does not match the requested server.')
  }

  return row
}

// 只读取配置和验证状态，不依赖工具目录。
export async function fetchStoredMcpConfiguration(
  companyId: string,
  serverId: string,
): Promise<McpServer> {
  const row = await fetchStoredMcpRecord(companyId, serverId)
  return toServer(row, [])
}

// 用于需要刷新完整详情的情况。
export async function fetchStoredMcpServer(
  companyId: string,
  serverId: string,
): Promise<McpServer> {
  const row = await fetchStoredMcpRecord(companyId, serverId)
  const tools = await fetchMcpTools(companyId, serverId)

  return toServer(row, tools)
}

export async function setStoredMcpServerEnabled(
  companyId: string,
  serverId: string,
  version: number,
  enabled: boolean,
): Promise<SavedServerResult> {
  requireCompany(companyId)
  requireServerId(serverId)
  requireVersion(version)

  if (typeof enabled !== 'boolean') {
    throw new Error('Choose a valid availability state.')
  }

  return apiRequest<SavedServerResult>(
    `/api/ai/mcp/servers/${encodeURIComponent(serverId)}/enabled`,
    {
      method: 'PATCH',
      auth: true,
      skipRefresh: true,
      body: { companyId, version, enabled },
    },
  )
}

export async function setStoredMcpToolEnabled(
  companyId: string,
  serverId: string,
  toolId: string,
  version: number,
  enabled: boolean,
): Promise<SavedToolResult> {
  requireCompany(companyId)
  requireServerId(serverId)
  requireVersion(version)

  if (
    typeof toolId !== 'string'
    || !/^[A-Za-z0-9_-]{1,36}$/.test(toolId)
  ) {
    throw new Error('Invalid MCP tool ID.')
  }

  if (typeof enabled !== 'boolean') {
    throw new Error('Choose a valid tool availability state.')
  }

  return apiRequest<SavedToolResult>(
    `/api/ai/mcp/servers/${encodeURIComponent(serverId)}`
      + `/tools/${encodeURIComponent(toolId)}/enabled`,
    {
      method: 'PATCH',
      auth: true,
      skipRefresh: true,
      body: { companyId, version, enabled },
    },
  )
}

export type McpToolBindings = {
  id: string
  serverId: string
  agentIds: string[]
}

export type SavedMcpToolBindings = McpToolBindings & {
  version: number
}

function requireToolId(toolId: string) {
  if (
    typeof toolId !== 'string'
    || !/^[A-Za-z0-9_-]{1,36}$/.test(toolId)
  ) {
    throw new Error('Invalid MCP tool ID.')
  }
}

function validateToolBindings(
  result: McpToolBindings,
  serverId: string,
  toolId: string,
) {
  if (
    !result
    || result.id !== toolId
    || result.serverId !== serverId
    || !Array.isArray(result.agentIds)
    || result.agentIds.length > 1000
    || result.agentIds.some(
      id => typeof id !== 'string'
        || !/^[A-Za-z0-9_-]{1,128}$/.test(id),
    )
    || new Set(result.agentIds).size !== result.agentIds.length
  ) {
    throw new Error('Invalid MCP Agent binding response.')
  }
}

export async function fetchStoredMcpToolBindings(
  companyId: string,
  serverId: string,
  toolId: string,
): Promise<McpToolBindings> {
  requireCompany(companyId)
  requireServerId(serverId)
  requireToolId(toolId)

  const result = await apiRequest<McpToolBindings>(
    `/api/ai/mcp/servers/${encodeURIComponent(serverId)}`
      + `/tools/${encodeURIComponent(toolId)}/agents`
      + `?companyId=${encodeURIComponent(companyId)}`,
    {
      auth: true,
      cache: 'no-store',
    },
  )

  validateToolBindings(result, serverId, toolId)

  return {
    ...result,
    agentIds: [...result.agentIds],
  }
}

export async function replaceStoredMcpToolBindings(
  companyId: string,
  serverId: string,
  toolId: string,
  version: number,
  agentIds: readonly string[],
): Promise<SavedMcpToolBindings> {
  requireCompany(companyId)
  requireServerId(serverId)
  requireToolId(toolId)
  requireVersion(version)

  if (!Number.isSafeInteger(version + 1)) {
    throw new Error('Reload the MCP tool before saving bindings.')
  }

  if (
    !Array.isArray(agentIds)
    || agentIds.length > 1000
    || agentIds.some(
      id => typeof id !== 'string'
        || !/^[A-Za-z0-9_-]{1,128}$/.test(id),
    )
    || new Set(agentIds).size !== agentIds.length
  ) {
    throw new Error('Choose valid, unique Agent IDs.')
  }

  const result = await apiRequest<SavedMcpToolBindings>(
    `/api/ai/mcp/servers/${encodeURIComponent(serverId)}`
      + `/tools/${encodeURIComponent(toolId)}/agents`,
    {
      method: 'PATCH',
      auth: true,
      skipRefresh: true,
      body: {
        companyId,
        version,
        agentIds: [...agentIds],
      },
    },
  )

  validateToolBindings(result, serverId, toolId)
  requireVersion(result.version)

  if (result.version !== version + 1) {
    throw new Error('Unexpected MCP tool binding version.')
  }

  const requestedIds = new Set(agentIds)
  if (
    result.agentIds.length !== requestedIds.size
    || result.agentIds.some(id => !requestedIds.has(id))
  ) {
    throw new Error('MCP Agent binding response does not match the saved selection.')
  }

  return {
    ...result,
    agentIds: [...result.agentIds],
  }
}

export type McpServerBindings = { serverId: string; version: number; agentIds: string[] }

function serverResource(companyId: string, serverId: string, resource: string) {
  requireCompany(companyId)
  requireServerId(serverId)
  return `/api/ai/mcp/servers/${encodeURIComponent(serverId)}/${resource}`
}

export async function fetchMcpServerBindings(companyId: string, serverId: string) {
  const path = serverResource(companyId, serverId, 'agents')
  const result = await apiRequest<McpServerBindings>(
    `${path}?companyId=${encodeURIComponent(companyId)}`, { auth: true, cache: 'no-store' },
  )
  validateServerBindings(result, serverId)
  return result
}

function validateServerBindings(result: McpServerBindings, serverId: string) {
  if (result?.serverId !== serverId || !Array.isArray(result.agentIds)
      || result.agentIds.some(id => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id))
      || new Set(result.agentIds).size !== result.agentIds.length) {
    throw new Error('Invalid MCP Server Agent response.')
  }
  requireVersion(result.version)
}

export async function saveMcpServerBindings(
  companyId: string, serverId: string, version: number, agentIds: string[],
) {
  requireVersion(version)
  const result = await apiRequest<McpServerBindings>(serverResource(companyId, serverId, 'agents'), {
    method: 'PATCH', auth: true, skipRefresh: true, body: { companyId, version, agentIds },
  })
  validateServerBindings(result, serverId)
  if (result.version !== version + 1 || result.agentIds.length !== agentIds.length
      || result.agentIds.some(id => !agentIds.includes(id))) {
    throw new Error('Unexpected MCP Server Agent save response.')
  }
  return result
}

export async function fetchMcpServerActivity(companyId: string, serverId: string) {
  const path = serverResource(companyId, serverId, 'activity')
  const events = await apiRequest<{id: number; eventType: string; outcome: string; time: string}[]>(
    `${path}?companyId=${encodeURIComponent(companyId)}`, { auth: true, cache: 'no-store' },
  )
  const labels: Record<string, string> = {
    server_created: 'Server created', server_updated: 'Server settings updated',
    verification: 'Connection verification', discovery: 'Tool discovery',
    agent_access: 'Agent assignments updated', tool_enabled: 'Tool enabled', tool_disabled: 'Tool disabled',
  }
  return events.map(event => ({
    id: String(event.id), time: event.time,
    message: `${labels[event.eventType] ?? 'Server operation'} · ${event.outcome}`,
  }))
}
