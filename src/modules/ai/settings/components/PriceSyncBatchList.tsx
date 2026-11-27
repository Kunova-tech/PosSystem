import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { PriceSyncDateRangeField } from './PriceSyncDateRangeField'
import { PriceSyncSelect as SidebarSelect } from './PriceSyncSelect'
import { IconRefresh } from '@/components/icons/Icons'
import { PriceSyncPagination } from './PriceSyncPagination'
import { useCompanyStore } from '@/stores/companyStore'
import {
  fetchPriceSyncBatches,
  type PriceSyncBatch,
  type PriceSyncBatchPage,
  type PriceSyncStatus,
} from '../services/modelPriceBatchService'
import './PriceSyncBatchList.css'

type ProviderOption = { id: string; name: string }

type LoadState = {
  key: string
  data?: PriceSyncBatchPage
  error?: string
}

const PAGE_SIZE = 25
const statusLabels = {
  RUNNING: 'Running',
  SUCCEEDED: 'Succeeded',
  FAILED: 'Failed',
}

const failureLabels: Record<string, string> = {
  CATALOG_UNAVAILABLE: 'Catalog unavailable',
  SYNC_CONFLICT: 'Configuration changed during sync',
  INTERRUPTED: 'Synchronization interrupted',
  WRITE_FAILED: 'Unable to save synchronization',
}

function initialDates() {
  const today = new Date()
  const end = today.toISOString().slice(0, 10)
  today.setUTCDate(today.getUTCDate() - 29)
  return { from: today.toISOString().slice(0, 10), to: end }
}

function utcRange(from: string, to: string) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(from) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(to) ||
    from > to
  ) return null

  const start = new Date(`${from}T00:00:00Z`)
  const end = new Date(`${to}T00:00:00Z`)

  if (
    !Number.isFinite(start.getTime()) ||
    !Number.isFinite(end.getTime()) ||
    start.toISOString().slice(0, 10) !== from ||
    end.toISOString().slice(0, 10) !== to
  ) return null

  end.setUTCDate(end.getUTCDate() + 1)
  return { from: start.toISOString(), to: end.toISOString() }
}

export function PriceSyncBatchList({
  companyId,
  providers,
  onSelect,
}: {
  companyId: string
  providers: ProviderOption[]
  onSelect: (batch: PriceSyncBatch) => void
}) {
  const [dates, setDates] = useState(initialDates)
  const [draftDates, setDraftDates] = useState(initialDates)
  const [providerId, setProviderId] = useState('all')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [retry, setRetry] = useState(0)
  const [state, setState] = useState<LoadState | null>(null)

  const range = utcRange(dates.from, dates.to)
  const validDraft = utcRange(draftDates.from, draftDates.to)
  const requestKey = JSON.stringify([
    companyId, dates, providerId, status, page, pageSize, retry,
  ])
  const currentState = state?.key === requestKey ? state : null
  const data = currentState?.data
  const error = currentState?.error
  const loading = !data && !error

  useEffect(() => {
    if (!range) return

    const controller = new AbortController()
    let active = true

    const current = () =>
      active &&
      !controller.signal.aborted &&
      useCompanyStore.getState().companyId === companyId

    void fetchPriceSyncBatches({
      companyId,
      providerId: providerId === 'all' ? undefined : providerId,
      status: status === 'all'
        ? undefined : status as PriceSyncStatus,
      ...range,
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
          : 'Unable to load synchronization history.',
      })
    })

    return () => {
      active = false
      controller.abort()
    }
  }, [
    companyId, providerId, status, page, pageSize, requestKey,
    range?.from, range?.to,
  ])

  return (
    <section className="ai-price-batch-list" aria-label="Synchronization batches">
      <div className="ai-price-batch-filters">
        <div className="ai-price-sync-date-filter">
          <span>Date range · UTC</span>
          <PriceSyncDateRangeField
            id="price-sync-date-range"
            label="Synchronization date range (UTC)"
            timeZone="UTC"
            value={draftDates}
            onChange={setDraftDates}
            onApply={range => {
              if (!utcRange(range.from, range.to)) return
              setPage(0)
              setDates({ ...range })
            }}
          />
        </div>

        <SidebarSelect
          id="price-sync-provider"
          label="Provider"
          value={providerId}
          options={[
            { value: 'all', label: 'All Providers' },
            ...providers.map(provider => ({
              value: provider.id, label: provider.name,
            })),
          ]}
          onChange={value => {
            setPage(0)
            setProviderId(value)
          }}
        />

        <SidebarSelect
          id="price-sync-status"
          label="Status"
          value={status}
          options={[
            { value: 'all', label: 'All statuses' },
            ...Object.entries(statusLabels).map(([value, label]) => ({
              value, label,
            })),
          ]}
          onChange={value => {
            setPage(0)
            setStatus(value)
          }}
        />

        <Button
          variant="secondary"
          className="ai-price-sync-refresh"
          aria-label="Reload synchronization history"
          title="Reload synchronization history"
          disabled={loading}
          onClick={() => setRetry(value => value + 1)}
        >
          <IconRefresh aria-hidden="true" />
        </Button>
      </div>

      {!validDraft && (
        <p role="alert">Select a valid date range.</p>
      )}

      {loading && <p role="status">Loading synchronization history…</p>}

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
        data.total === 0 ? (
          <div className="ai-price-sync-empty" role="status">
            <p>No synchronization batches match these filters.</p>
            <span>Completed synchronization attempts will appear here. Try another date range or filter if needed.</span>
          </div>
        ) : (
          <>
            <div className="ai-price-batch-table-wrap">
              <table className="ai-price-batch-table">
                <thead>
                  <tr>
                    <th>Started (UTC)</th>
                    <th>Provider</th>
                    <th>Status</th>
                    <th>Changes</th>
                    <th>Actor</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map(batch => (
                    <tr key={batch.id}>
                      <td>{utcTime(batch.startedAt).slice(0, 10)}<small>{utcTime(batch.startedAt).slice(11)} UTC</small></td>
                      <td title={
                        providers.find(item => item.id === batch.providerId)
                          ?.name ?? batch.providerId
                      }>
                        {providers.find(item => item.id === batch.providerId)
                          ?.name ?? batch.providerId}
                      </td>
                      <td>
                        <span
                          className={`ai-price-batch-status ai-price-batch-status--${batch.status.toLowerCase()}`}
                        >
                          {statusLabels[batch.status]}
                        </span>

                        {batch.status === 'FAILED' && (
                          <details className="ai-price-sync-error-details">
                            <summary aria-label="View synchronization error">Error details</summary>
                            <div role="note">
                              <strong>{failureLabels[batch.errorCode ?? ''] ?? 'Synchronization failed'}</strong>
                              <p>No price changes were committed by this batch.</p>
                              <code>{batch.errorCode ?? 'UNKNOWN_ERROR'}</code>
                            </div>
                          </details>
                        )}
                      </td>
                      <td className="ai-price-batch-counts">
                        <strong>{batch.status === 'RUNNING' ? '—' : batch.changedModels}</strong>
                        <span> changed</span><small>{batch.totalModels} checked</small>
                      </td>
                      <td title={batch.actorName?.trim() || (batch.actorUserId ? 'User unavailable' : 'Not recorded')}>
                        {batch.actorName?.trim() || (batch.actorUserId ? 'User unavailable' : 'Not recorded')}
                      </td>
                      <td>
                        <Button
                          variant="ghost"
                          className="ai-price-sync-view-changes"
                          disabled={
                            batch.status !== 'SUCCEEDED' ||
                            batch.changedModels === 0
                          }
                          title={
                            batch.status === 'RUNNING'
                              ? 'This batch has not finished.'
                              : batch.status === 'FAILED'
                                ? 'This batch committed no price changes.'
                                : batch.changedModels === 0
                                  ? 'Catalog prices were unchanged.'
                                  : 'View models whose catalog pricing changed.'
                          }
                          onClick={() => onSelect(batch)}
                        >
                          View changes
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <PriceSyncPagination
              page={page}
              pageSize={pageSize}
              total={data.total}
              label="Sync batch pages"
              onPageChange={setPage}
              onPageSizeChange={size => { setPage(0); setPageSize(size) }}
            />
          </>
        )
      )}
    </section>
  )
}

function utcTime(value: string) {
  return new Date(value).toISOString()
    .slice(0, 19).replace('T', ' ')
}
