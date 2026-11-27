import { apiRequest } from '@/services/httpClient'

// Decimal amounts and token totals stay strings: never round database values through Number.
export type UsageRequest = {
  usageRequestId: string; requestId: string; startedAt: string; finishedAt: string | null
  providerId: string | null; modelId: string | null; userId: string; agentId: string | null
  modelName?: string | null; providerName?: string | null; userName?: string | null; agentName?: string | null
  outcome: string; errorCode: string | null; roundCount: number
  inputTokens: string | null; outputTokens: string | null
  inputTokensComplete: boolean; outputTokensComplete: boolean
  costKnown: boolean; costUsd: string | null; costSource: string
}
export type UsageRequestRound = {
  round: number; inputTokens: string | null; outputTokens: string | null
  inputPriceUsdPerMillion: string | null; outputPriceUsdPerMillion: string | null
  estimatedCostUsd: string | null; reportedCostUsd: string | null; costUsd: string | null; costSource: string
  cacheReadTokens?: string | null
  cacheWriteTokens?: string | null
  cacheReadPriceUsdPerMillion?: string | null
  estimateMethod?: string | null
  cacheWritePriceUsdPerMillion?: string | null
}
export type UsageRequestPage = { items: UsageRequest[]; total: number; page: number; size: number }
export type UsageRequestDetail = { request: UsageRequest; rounds: UsageRequestRound[] }

export function fetchCompanyUsageRequests(companyId: string, from: string, to: string,
  q: string, page: number, size: number, signal: AbortSignal) {
  const query = new URLSearchParams({ companyId, from, to, q, page: String(page), size: String(size) })
  return apiRequest<UsageRequestPage>(`/api/ai/usage/requests?${query}`, {
    auth: true, skipRefresh: true, cache: 'no-store', signal,
  })
}

export function fetchCompanyUsageRequest(companyId: string, id: string, signal: AbortSignal) {
  return apiRequest<UsageRequestDetail>(
    `/api/ai/usage/requests/${encodeURIComponent(id)}?${new URLSearchParams({ companyId })}`,
    { auth: true, skipRefresh: true, cache: 'no-store', signal },
  )
}

export function exactUsageUsd(value: string | null) {
  if (value == null) return 'Unknown'
  // Formatting only. No floating-point arithmetic or recalculation of costs.
  const trimmed = value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value
  return '$' + (trimmed === '0' ? '0.00' : trimmed)
}

export const usageCostSource = (source: string) => ({
  PLATFORM_REPORTED: 'Platform reported', ESTIMATED: 'Configured estimate', MIXED: 'Mixed', UNKNOWN: 'Unknown',
}[source] ?? source)

export const usageOutcome = (outcome: string) => ({
  SUCCEEDED: 'Succeeded', FAILED: 'Failed', CANCELLED: 'Cancelled', TIMED_OUT: 'Timed out', RUNNING: 'Running',
}[outcome] ?? outcome)
