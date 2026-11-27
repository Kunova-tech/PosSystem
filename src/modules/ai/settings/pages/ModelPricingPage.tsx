import { SearchField } from '@/components/ui/SearchField'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useCompanyStore } from '@/stores/companyStore'
import { Button } from '@/components/ui/Button'
import { SidebarSelect } from '@/components/navigation/SidebarSelect'
import { TablePanel } from '@/components/ui/TablePanel'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { AiSettingsShell } from '../components/AiSettingsShell'
import { ModelsPagination } from '../components/ModelsPagination'
import { useSettingsPagination } from '../hooks/useSettingsPagination'
import { fetchProviders } from '../services/settingsService'
import { IconButton } from '@/components/ui/IconButton'
import { IconRefresh } from '@/components/icons/Icons'
import { modelPriceExplanation } from '../services/modelPriceExplanation'
import { ModelPriceDetails } from '../components/ModelPriceDetails'
import { PriceSyncHistory } from '../components/PriceSyncHistory'
import {
    fetchModelPrices,
    syncModelPrices,
    fetchPriceCapabilities,
    type ModelPriceItem,
} from '../services/modelPricesService'
import type { AiProvider } from '../types/settings'

import '@/modules/ai/shared/AiConsole.css'
import './AiSettingsPage.css'
import './AiSettingsDirectory.css'
import './CompanyModelsPage.css'

type PriceRow = ModelPriceItem & {
    providerId: string
    providerName: string
}

const statusLabels: Record<string, string> = {
    NOT_SYNCED: 'Not synced',
    BASIC: 'Basic',
    COMPLEX: 'Complex',
    MISSING: 'Missing',
    UNSUPPORTED: 'Unsupported',
}

function amount(value: string | null) {
    if (value === null) return '—'

    const trimmed = value.includes('.')
        ? value.replace(/0+$/, '').replace(/\.$/, '')
        : value

    return `$${trimmed || '0'}`
}

export function ModelPricingPage() {
    const companyId = useCompanyStore(state => state.companyId)

    return (
        <AiSettingsShell>
            <PricingWorkspace key={companyId} companyId={companyId} />
        </AiSettingsShell>
    )
}

function PricingWorkspace({ companyId }: { companyId: string }) {
    const navigate = useNavigate()
    const [params] = useSearchParams()

    const [providers, setProviders] = useState<AiProvider[]>([])
    const [items, setItems] = useState<PriceRow[]>([])
    const [providerId, setProviderId] = useState(
        () => params.get('providerId') || 'all',
    )
    const [query, setQuery] = useState('')
    const [status, setStatus] = useState('all')
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [attempt, setAttempt] = useState(0)
    const [syncing, setSyncing] = useState(false)
    const [needsReload, setNeedsReload] = useState(false)
    const [message, setMessage] = useState<string | null>(null)
    const [capabilities, setCapabilities] = useState({
        canSync: false,
        canEdit: false,
    })
    const [selectedPrice, setSelectedPrice] = useState<PriceRow | null>(null)
    const [historyOpen, setHistoryOpen] = useState(false)

    const mutation = useRef(false)
    const mounted = useRef(false)

    useEffect(() => {
        mounted.current = true
        return () => {
            mounted.current = false
        }
    }, [])

    useEffect(() => {
        let active = true
        const controller = new AbortController()

        setLoading(true)
        setSelectedPrice(null)
        setCapabilities({ canSync: false, canEdit: false })
        setError(null)
        setItems([])
        setProviders([])

        async function load() {
            try {
                const access = await fetchPriceCapabilities(
                    companyId,
                    controller.signal,
                )

                if (!active) return
                setCapabilities(access)

                const result = await fetchProviders(companyId)
                if (!active) return

                const available = result.items.filter(
                    provider => provider.companyId === companyId,
                )

                setProviders(available)

                if (
                    providerId !== 'all' &&
                    !available.some(provider => provider.id === providerId)
                ) {
                    throw new Error('Provider is not available in this company.')
                }

                const targets = providerId === 'all'
                    ? available
                    : available.filter(provider => provider.id === providerId)

                const loaded: PriceRow[] = []

                // Limit concurrent requests when viewing multiple Providers.
                for (let offset = 0; offset < targets.length; offset += 4) {
                    if (!active) return

                    const batch = await Promise.all(
                        targets.slice(offset, offset + 4).map(async provider => {
                            const prices = await fetchModelPrices(
                                companyId,
                                provider.id,
                                controller.signal,
                            )

                            return prices.map(item => ({
                                ...item,
                                providerId: provider.id,
                                providerName: provider.name,
                            }))
                        }),
                    )

                    loaded.push(...batch.flat())
                }

                if (!active) return

                loaded.sort((a, b) =>
                    a.modelName.localeCompare(b.modelName) ||
                    a.providerName.localeCompare(b.providerName),
                )

                setItems(loaded)
                setNeedsReload(false)
            } catch (caught) {
                if (!active) return

                setItems([])
                setError(
                    caught instanceof Error
                        ? caught.message
                        : 'Unable to load model prices.',
                )
            } finally {
                if (active) setLoading(false)
            }
        }

        void load()

        return () => {
            active = false
            controller.abort()
        }
    }, [companyId, providerId, attempt])


    async function synchronize() {
        if (
            !capabilities.canSync ||
            mutation.current ||
            loading ||
            needsReload ||
            providerId === 'all'
        ) return

        const targetProvider = providerId

        mutation.current = true
        setSyncing(true)
        setNeedsReload(true)
        setError(null)
        setMessage(null)

        try {
            const result = await syncModelPrices(
                companyId,
                targetProvider,
            )

            if (
                !mounted.current ||
                useCompanyStore.getState().companyId !== companyId
            ) return

            setMessage(
                `Checked ${result.total} models: ` +
                `${result.basic} basic, ` +
                `${result.complex} complex, ` +
                `${result.missing} missing, ` +
                `${result.unsupported} unsupported.`,
            )

            // Read the saved prices back; do not repeat the write.
            setAttempt(value => value + 1)
        } catch (caught) {
            if (
                !mounted.current ||
                useCompanyStore.getState().companyId !== companyId
            ) return

            const reason = caught instanceof Error
                ? caught.message
                : 'Price synchronization failed.'

            setError(
                `${reason} Reload prices before trying again.`,
            )
        } finally {
            mutation.current = false
            if (mounted.current) setSyncing(false)
        }
    }

    const needle = query.trim().toLowerCase()

    const filtered = items.filter(item =>
        item.modelName.toLowerCase().includes(needle) &&
        (status === 'all' || item.pricing.catalogStatus === status),
    )

    const { tableRef, rows, pagination } = useSettingsPagination(
        filtered,
        loading,
        JSON.stringify([providerId, query, status]),
        { fitCompletePages: true },
    )

    return (
        <div className="console-page console-page--internal-table-scroll ai-company-models-page">
            <TablePanel>
                <TableToolbar
                    search={
                        <SearchField
                            aria-label="Search model prices"
                            placeholder="Search model names…"
                            value={query}
                            onChange={event => setQuery(event.target.value)}
                        />
                    }
                    filters={
                        <>
                            <SidebarSelect
                                id="pricing-provider"
                                label="Provider"
                                hideLabel
                                value={providerId}
                                options={[
                                    { value: 'all', label: 'All Providers' },
                                    ...providers.map(provider => ({
                                        value: provider.id,
                                        label: provider.name,
                                    })),
                                ]}
                                onChange={setProviderId}
                                disabled={loading || syncing}
                            />
                            <SidebarSelect
                                id="pricing-status"
                                label="Pricing status"
                                hideLabel
                                value={status}
                                options={[
                                    { value: 'all', label: 'All pricing statuses' },
                                    ...Object.entries(statusLabels).map(([value, label]) => ({
                                        value,
                                        label,
                                    })),
                                ]}
                                onChange={setStatus}
                            />
                        </>
                    }
                    actions={
                        <>
                            <Button
                                variant="secondary"
                                disabled={loading || syncing}
                                onClick={() => setHistoryOpen(true)}
                            >
                                Sync history
                            </Button>
                            <Button
                                variant="secondary"
                                disabled={
                                    !capabilities.canSync ||
                                    loading ||
                                    syncing ||
                                    needsReload ||
                                    !!error ||
                                    providerId === 'all'
                                }
                                title={!capabilities.canSync
                                    ? 'Price synchronization is unavailable in the current server mode.'
                                    : providerId === 'all'
                                        ? 'Select a Provider to synchronize its prices.'
                                        : undefined}
                                onClick={() => void synchronize()}
                            >
                                {syncing ? 'Syncing…' : 'Sync prices'}
                            </Button>
                            <IconButton
                                label="Reload prices"
                                disabled={loading || syncing}
                                onClick={() => setAttempt(value => value + 1)}
                            >
                                <IconRefresh
                                    className={loading ? 'ai-catalog-spinning' : undefined}
                                />
                            </IconButton>
                            <Button
                                variant="secondary"
                                disabled={syncing}
                                onClick={() => navigate('/ai/ai/ai-settings/models')}
                            >
                                Back to Models
                            </Button>
                        </>
                    }
                />

                <p style={{ margin: '12px 16px', color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)' }}>
                    Catalog rates are reference prices. Platform-reported costs
                    take priority. Estimates require supported pricing and
                    sufficient usage data. Missing prices remain unknown;
                    existing usage costs stay unchanged.
                </p>

                {message && <p role="status" style={{ margin: '12px 16px' }}>{message}</p>}

                {loading ? (
                    <div className="ai-company-models-empty" role="status">
                        Loading model prices…
                    </div>
                ) : error ? (
                    <div className="ai-company-models-empty" role="alert">
                        <strong>Unable to load model prices</strong>
                        <p>{error}</p>
                        <Button
                            variant="secondary"
                            onClick={() => setAttempt(value => value + 1)}
                        >
                            Retry
                        </Button>
                    </div>
                ) : filtered.length === 0 ? (
                    <div className="ai-company-models-empty">
                        No model prices match this selection.
                    </div>
                ) : (
                    <div className="console-table-wrap" ref={tableRef}>
                        <table
                            className="console-table console-table--fixed"
                            style={{ minWidth: 900 }}
                        >
                            <thead>
                                <tr>
                                    <th style={{ width: '28%' }}>Model</th>
                                    <th style={{ width: '22%' }}>Provider</th>
                                    <th style={{ textAlign: 'center' }}>Catalog input / 1M (USD)</th>
                                    <th style={{ textAlign: 'center' }}>Catalog output / 1M (USD)</th>
                                    <th>Pricing status</th>
                                    <th style={{ width: 100, textAlign: 'center' }}>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map(item => {
                                    const pricing = item.pricing

                                    return (
                                        <tr key={`${item.providerId}:${item.modelConfigId}`}>
                                            <td>
                                                <div className="ai-company-model-name">
                                                    <button
                                                        type="button"
                                                        className="ai-price-details-link"
                                                        title={`View pricing details: ${item.modelName}`}
                                                        disabled={loading || syncing}
                                                        onClick={() => setSelectedPrice(item)}
                                                    >
                                                        {item.modelName}
                                                    </button>
                                                </div>
                                            </td>
                                            <td>
                                                <span
                                                    className="ai-company-model-provider"
                                                    title={item.providerName}
                                                >
                                                    {item.providerName}
                                                </span>
                                            </td>
                                            <td style={{ textAlign: 'center' }}>
                                                {amount(pricing.autoInputUsdPerMillion)}
                                            </td>
                                            <td style={{ textAlign: 'center' }}>
                                                {amount(pricing.autoOutputUsdPerMillion)}
                                            </td>
                                            <td>
                                                <div className="ai-price-status-details">
                                                    <span title={modelPriceExplanation(pricing)}>
                                                        {statusLabels[pricing.catalogStatus]}
                                                        {['COMPLEX', 'UNSUPPORTED'].includes(pricing.catalogStatus) ? ' ⓘ' : ''}
                                                    </span>
                                                </div>
                                                {pricing.lastSyncStatus === 'FAILED' && (
                                                    <div>Last sync failed</div>
                                                )}
                                            </td>
                                            <td style={{ textAlign: 'center' }}>
                                                <Button
                                                    variant="secondary"
                                                    aria-label={`View pricing details: ${item.modelName} (${item.providerName})`}
                                                    disabled={loading || syncing}
                                                    onClick={() => setSelectedPrice(item)}
                                                >
                                                    Details
                                                </Button>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                )}

                <ModelsPagination
                    {...pagination}
                    id="model-pricing-page-size"
                    pagesLabel="Model pricing pages"
                />
            </TablePanel>
            {selectedPrice && (
                <ModelPriceDetails
                    key={`${selectedPrice.providerId}:${selectedPrice.modelConfigId}`}
                    providerName={selectedPrice.providerName}
                    item={selectedPrice}
                    onClose={() => setSelectedPrice(null)}
                />
            )}
            {historyOpen && (
                <PriceSyncHistory
                    key={companyId}
                    companyId={companyId}
                    providers={providers}
                    onClose={() => setHistoryOpen(false)}
                />
            )}
        </div>
    )
}
