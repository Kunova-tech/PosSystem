import { apiRequest } from '@/services/httpClient'

export type ModelPreferences = {
  companyId: string
  defaultModelConfigId: string | null
  recommendedModelConfigIds: string[]
  version: number
  storageReady: boolean
}

function validateResponse(result: ModelPreferences): ModelPreferences {
  if (
    !result ||
    !Array.isArray(result.recommendedModelConfigIds) ||
    !Number.isSafeInteger(result.version) ||
    typeof result.storageReady !== 'boolean'
  ) {
    throw new Error('Invalid model preferences response.')
  }

  return result
}

export async function fetchModelPreferences(
  companyId: string,
): Promise<ModelPreferences> {
  const query = new URLSearchParams({ companyId })

  const result = validateResponse(
    await apiRequest<ModelPreferences>(
      `/api/ai/model-preferences?${query}`,
      {
        auth: true,
        skipRefresh: true,
        cache: 'no-store',
      },
    ),
  )

  if (result.companyId !== companyId) {
    throw new Error('Model preferences belong to a different company.')
  }

  return result
}

export async function saveModelPreferences(
  input: ModelPreferences,
): Promise<ModelPreferences> {
  const result = validateResponse(
    await apiRequest<ModelPreferences>(
      '/api/ai/model-preferences',
      {
        method: 'PUT',
        body: input,
        auth: true,
        skipRefresh: true,
      },
    ),
  )

  if (
    result.companyId !== input.companyId ||
    result.version !== input.version + 1
  ) {
    throw new Error(
      'Preferences response did not match the saved company/version. Reload to confirm.',
    )
  }

  return result
}
