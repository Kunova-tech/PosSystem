import { apiRequest } from '@/services/httpClient'
import { auxiliaryCompanyQuery } from './aiAuxiliaryRequest'

export type ConnectionTestInput = {
  baseUrl: string
  apiKey: string
  modelId: string
}

export type ConnectionTestResult = {
  ok: boolean
  message: string
  reply?: string
}

export async function testModelConnection(
  companyId: string,
  input: ConnectionTestInput,
): Promise<ConnectionTestResult> {
  const query = auxiliaryCompanyQuery(companyId)

  return apiRequest<ConnectionTestResult>(
    `/api/ai/test-connection?${query}`,
    {
      method: 'POST',
      body: input,
      auth: true,
      skipRefresh: true,
    },
  )
}
