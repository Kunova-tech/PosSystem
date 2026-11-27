import { apiRequest } from '@/services/httpClient'
import { auxiliaryCompanyQuery } from './aiAuxiliaryRequest'

export type ModelCapabilities = {
    chat: boolean
    vision: boolean
    toolCalling: boolean
    contextWindow: number | null
}

type CapabilitiesResponse =
    | {
        ok: true
        modelId: string
        capabilities: ModelCapabilities
        supportsTemperature?: boolean
    }
    | {
        ok: false
        message: string
    }

export async function fetchModelCapabilities(
    companyId: string,
    modelId: string,
): Promise<ModelCapabilities> {
    return (await fetchModelRuntimeMetadata(companyId, modelId)).capabilities
}

export async function fetchModelRuntimeMetadata(
    companyId: string,
    modelId: string,
): Promise<{
    capabilities: ModelCapabilities
    supportsTemperature: boolean
}> {
    const normalizedId = modelId.trim()

    if (!normalizedId) {
        throw new Error('Enter a model ID.')
    }

    const query = auxiliaryCompanyQuery(companyId)
    query.set('modelId', normalizedId)

    const result = await apiRequest<CapabilitiesResponse>(
        `/api/ai/model-capabilities?${query}`,
        {
            auth: true,
            skipRefresh: true,
            cache: 'no-store',
        },
    )

    if (!result.ok) {
        throw new Error(result.message)
    }

    return { capabilities: result.capabilities, supportsTemperature: result.supportsTemperature === true }
}
