import type { ModelCapabilities } from './modelCapabilitiesService'
import { apiRequest } from '@/services/httpClient'
import { auxiliaryCompanyQuery } from './aiAuxiliaryRequest'

export type CatalogModel = {
    modelId: string
    name: string
    description: string
    capabilities: ModelCapabilities | null
    capabilityError: string | null
}

type CatalogResponse =
    | {
        ok: true
        source: 'openrouter'
        items: CatalogModel[]
        count: number
        checkedAt: string
    }
    | {
        ok: false
        message: string
    }

export async function fetchOpenRouterModelCatalog(companyId: string) {
    const query = auxiliaryCompanyQuery(companyId)

    const result = await apiRequest<CatalogResponse>(
        `/api/ai/openrouter/models?${query}`,
        {
            auth: true,
            skipRefresh: true,
            cache: 'no-store',
        },
    )

    if (!result.ok) {
        throw new Error(result.message)
    }

    if (
        result.source !== 'openrouter' ||
        !Array.isArray(result.items) ||
        result.items.length === 0 ||
        result.count !== result.items.length ||
        !Number.isFinite(Date.parse(result.checkedAt))
    ) {
        throw new Error('模型目录为空或格式异常，未执行同步。')
    }

    return result
}