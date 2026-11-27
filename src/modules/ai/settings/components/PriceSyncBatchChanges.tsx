import { SearchField } from '@/components/ui/SearchField'
import { useEffect, useState } from 'react'
import { PriceSyncPagination } from './PriceSyncPagination'
import { Button } from '@/components/ui/Button'
import { useCompanyStore } from '@/stores/companyStore'
import {
    fetchPriceBatchChanges,
    type PriceSyncBatch,
    type PriceBatchChangesPage,
} from '../services/modelPriceBatchService'
import type { PriceHistoryItem } from '../services/modelPricesService'
import './PriceSyncBatchChanges.css'

const PAGE_SIZE = 25

type LoadState = {
    key: string
    data?: PriceBatchChangesPage
    error?: string
}

export function PriceSyncBatchChanges({
    companyId,
    providerName,
    batch,
    onBack,
}: {
    companyId: string
    providerName: string
    batch: PriceSyncBatch
    onBack: () => void
}) {
    const [draft, setDraft] = useState('')
    const [search, setSearch] = useState('')
    const [page, setPage] = useState(0)
    const [pageSize, setPageSize] = useState(PAGE_SIZE)
    const [retry, setRetry] = useState(0)
    const [state, setState] = useState<LoadState | null>(null)
    const [expanded, setExpanded] = useState<{ key: string; id: number } | null>(null)

    const requestKey = JSON.stringify([
        companyId, batch.providerId, batch.id, search, page, pageSize, retry,
    ])
    const currentState = state?.key === requestKey ? state : null
    const data = currentState?.data
    const error = currentState?.error
    const loading = !data && !error
    const savedBatch = data?.batch ?? batch

    useEffect(() => {
        const controller = new AbortController()
        let active = true

        const current = () =>
            active &&
            !controller.signal.aborted &&
            useCompanyStore.getState().companyId === companyId

        void fetchPriceBatchChanges({
            companyId,
            providerId: batch.providerId,
            batchId: batch.id,
            search,
            page,
            pageSize,
        }, controller.signal).then(result => {
            if (!current()) return

            const lastPage = Math.max(
                0, Math.ceil(result.total / pageSize) - 1,
            )

            if (result.available && page > lastPage) {
                setPage(lastPage)
                return
            }

            setState({ key: requestKey, data: result })
        }).catch(caught => {
            if (!current()) return

            setState({
                key: requestKey,
                error: caught instanceof Error
                    ? caught.message
                    : 'Unable to load batch changes.',
            })
        })

        return () => {
            active = false
            controller.abort()
        }
    }, [companyId, batch.providerId, batch.id, search, page, pageSize, requestKey])

    return (
        <section className="ai-price-batch-changes" aria-label="Batch model changes">
            <div className="ai-price-batch-changes-heading">
                <Button autoFocus variant="secondary" onClick={onBack}>
                    Back to sync history
                </Button>
                <div>
                    <h3>{providerName}</h3>
                    <p>
                        {savedBatch.totalModels} models checked ·{' '}
                        {savedBatch.changedModels} changed
                    </p>
                    <details className="ai-price-sync-batch-meta">
                        <summary>Batch details</summary>
                        <p>Started: {new Date(savedBatch.startedAt).toISOString().replace('T', ' ').replace('Z', ' UTC')}</p>
                        <p>Actor: {savedBatch.actorName?.trim() || (savedBatch.actorUserId ? 'User unavailable' : 'Not recorded')}</p>
                        <small>User ID: {savedBatch.actorUserId ?? 'Not recorded'}</small>
                        <small>Reference: {batch.id}</small>
                    </details>
                </div>
            </div>

            <form
                className="ai-price-batch-changes-search"
                onSubmit={event => {
                    event.preventDefault()
                    if (draft.trim().length > 200) return
                    setPage(0)
                    setSearch(draft.trim())
                }}
            >
                <SearchField
                    aria-label="Search changed model IDs"
                    placeholder="Search model IDs…"
                    value={draft}
                    maxLength={200}
                    onChange={event => setDraft(event.target.value)}
                />
                <Button type="submit" variant="secondary">
                    Search
                </Button>
                <Button
                    type="button"
                    variant="secondary"
                    disabled={loading}
                    onClick={() => setRetry(value => value + 1)}
                >
                    Reload
                </Button>
            </form>

            {loading && <p role="status">Loading model changes…</p>}

            {error && (
                <div role="alert">
                    <p>{error}</p>
                    <Button
                        variant="secondary"
                        onClick={() => setRetry(value => value + 1)}
                    >
                        Retry
                    </Button>
                </div>
            )}

            {data && !data.available && (
                <p>Synchronization history is not enabled for this environment.</p>
            )}

            {data?.available && (
                <>
                    {data.total === 0 ? (
                        <p>No model changes match this search.</p>
                    ) : (
                        <div className="ai-price-batch-table-wrap">
                            <table className="ai-price-batch-table">
                                <thead>
                                    <tr>
                                        <th>Model ID</th>
                                        <th>
                                            Recorded changes
                                            <small className="ai-price-change-units">Token rates: USD / 1M tokens</small>
                                        </th>
                                        <th>Details</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.items.flatMap(item => [
                                        <tr key={`${item.history.id}:summary`}>
                                            <td>{item.modelId}</td>
                                            <td>
                                                <ul className="ai-price-change-summary">
                                                    {changeSummary(item.history).map((line, index) => (
                                                        <li key={index}>{line}</li>
                                                    ))}
                                                </ul>
                                            </td>
                                            <td>
                                                <Button
                                                    variant="secondary"
                                                    aria-expanded={expanded?.key === requestKey && expanded.id === item.history.id}
                                                    aria-controls={expanded?.key === requestKey && expanded.id === item.history.id
                                                        ? `price-sync-change-${item.history.id}` : undefined}
                                                    aria-label={`Toggle saved snapshots for ${item.modelId}`}
                                                    onClick={() => setExpanded(previous =>
                                                        previous?.key === requestKey && previous.id === item.history.id
                                                            ? null : { key: requestKey, id: item.history.id })}
                                                >
                                                    {expanded?.key === requestKey && expanded.id === item.history.id ? 'Hide details' : 'Details'}
                                                </Button>
                                            </td>
                                        </tr>,
                                        ...(expanded?.key === requestKey && expanded.id === item.history.id ? [
                                            <tr key={`${item.history.id}:details`}>
                                                <td colSpan={3}>
                                                    <section
                                                        id={`price-sync-change-${item.history.id}`}
                                                        className="ai-price-change-snapshots"
                                                        aria-label={`Saved snapshots for ${item.modelId}`}
                                                    >
                                                        <h4>{item.modelId}</h4>
                                                        <div className="ai-price-change-metadata">
                                                            <span>Version {item.history.beforeVersion ?? '—'} → {item.history.afterVersion}</span>
                                                            <span title={item.history.actorUserId ?? undefined}>Actor: {item.history.actorUserId === savedBatch.actorUserId ? (savedBatch.actorName?.trim() || (item.history.actorUserId ? 'User unavailable' : 'Not recorded')) : (item.history.actorUserId ? 'User unavailable' : 'Not recorded')}</span>
                                                            <span>{new Date(item.history.changedAt).toISOString()
                                                                .replace('T', ' ').replace('Z', ' UTC')}</span>
                                                        </div>
                                                        <table className="ai-price-change-comparison">
                                                            <thead><tr><th>Changed field</th><th>Before</th><th>After</th></tr></thead>
                                                            <tbody>{changedFields(item.history).map(row => <tr key={row.label}><td>{row.label}</td><td>{row.before}</td><td>{row.after}</td></tr>)}</tbody>
                                                        </table>
                                                        <details className="ai-price-sync-technical">
                                                        <summary>Technical snapshots</summary>
                                                        <p className="ai-price-change-units">Raw catalog rules retain their original units.</p>
                                                        <div className="ai-price-snapshot-grid">
                                                            <div><h4>Before</h4><pre>{snapshotText(item.history.beforeSnapshot)}</pre></div>
                                                            <div><h4>After</h4><pre>{snapshotText(item.history.afterSnapshot)}</pre></div>
                                                        </div>
                                                        </details>
                                                    </section>
                                                </td>
                                            </tr>,
                                        ] : []),
                                    ])}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {data.total > 0 && (
                        <PriceSyncPagination
                            page={page}
                            pageSize={pageSize}
                            total={data.total}
                            label="Batch model change pages"
                            onPageChange={setPage}
                            onPageSizeChange={size => { setPage(0); setPageSize(size) }}
                        />
                    )}
                </>
            )}
        </section>
    )
}

function snapshot(value: string | null): Record<string, unknown> | null {
    return value === null ? null : JSON.parse(value)
}

function price(value: unknown): string {
    if (typeof value !== 'string') return '—'
    const compact = value.includes('.')
        ? value.replace(/0+$/, '').replace(/\.$/, '')
        : value
    return `$${compact || '0'}`
}

function canonical(value: unknown): string {
    if (Array.isArray(value)) {
        return `[${value.map(canonical).join(',')}]`
    }
    if (value !== null && typeof value === 'object') {
        return `{${Object.entries(value)
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
            .join(',')}}`
    }
    return JSON.stringify(value) ?? 'undefined'
}

function changeSummary(history: PriceHistoryItem): string[] {
    const before = snapshot(history.beforeSnapshot)
    const after = snapshot(history.afterSnapshot)!
    const lines: string[] = []

    if (!before) lines.push('Initial catalog snapshot')

    for (const [field, label] of [
        ['autoInputUsdPerMillion', 'Input'],
        ['autoOutputUsdPerMillion', 'Output'],
    ]) {
        if (price(before?.[field]) !== price(after[field])) {
            lines.push(`${label}: ${price(before?.[field])} → ${price(after[field])}`)
        }
    }

    if (before?.catalogStatus !== after.catalogStatus) {
        lines.push(
            `Pricing status: ${before?.catalogStatus ?? '—'} → ${after.catalogStatus ?? '—'}`,
        )
    }

    if (
        canonical(extraPricing(before)) !== canonical(extraPricing(after))
    ) {
        lines.push('Other catalog pricing rules changed')
    }

    if (before?.catalogSource !== after.catalogSource) {
        lines.push(
            `Source: ${before?.catalogSource ?? '—'} → ${after.catalogSource ?? '—'}`,
        )
    }

    return lines.length ? lines : ['Other catalog pricing content changed']
}

function snapshotText(value: string | null): string {
    return value === null
        ? 'No previous catalog record'
        : JSON.stringify(JSON.parse(value), null, 2)
}

function extraPricing(value: Record<string, unknown> | null): unknown {
    const pricing = value?.catalogPricing
    if (pricing === undefined || pricing === null) return null
    if (typeof pricing !== 'object' || Array.isArray(pricing)) return pricing
    return Object.fromEntries(Object.entries(pricing)
        .filter(([key]) => key !== 'prompt' && key !== 'completion'))
}

function changedFields(history: PriceHistoryItem) {
    const before = snapshot(history.beforeSnapshot)
    const after = snapshot(history.afterSnapshot)!
    const rows: {label:string;before:string;after:string}[] = []
    for (const [key,label] of [['autoInputUsdPerMillion','Input / 1M tokens'],['autoOutputUsdPerMillion','Output / 1M tokens']]) {
        if (price(before?.[key]) !== price(after[key])) rows.push({label,before:price(before?.[key]),after:price(after[key])})
    }
    if (before?.catalogStatus !== after.catalogStatus) rows.push({label:'Pricing status',before:String(before?.catalogStatus ?? '—'),after:String(after.catalogStatus ?? '—')})
    if (canonical(extraPricing(before)) !== canonical(extraPricing(after))) rows.push({label:'Additional billing rules',before:before ? 'Previous rules' : '—',after:'Rules changed · see technical snapshots'})
    return rows.length ? rows : [{label:'Catalog content',before:before ? 'Previous snapshot' : '—',after:'Updated snapshot'}]
}
