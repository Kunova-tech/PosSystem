import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { useCompanyStore } from '@/stores/companyStore'
import {
  fetchModelPriceHistory,
  type PriceHistoryPage,
} from '../services/modelPricesService'

type LoadState = {
  key: string
  data?: PriceHistoryPage
  error?: string
}

const PAGE_SIZE = 10

const changeLabels = {
  MANUAL_SAVE: 'Manual rates changed',
  MODE_CHANGE: 'Price mode changed',
  CATALOG_SYNC: 'Catalog pricing changed',
}

export function ModelPriceHistory({
  companyId,
  providerId,
  modelConfigId,
}: {
  companyId: string
  providerId: string
  modelConfigId: string
}) {
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState(0)
  const [retry, setRetry] = useState(0)
  const [state, setState] = useState<LoadState | null>(null)

  const requestKey = JSON.stringify([
    companyId, providerId, modelConfigId, page, retry,
  ])
  const currentState = state?.key === requestKey ? state : null
  const data = currentState?.data
  const error = currentState?.error
  const loading = open && !data && !error

  useEffect(() => {
    if (!open) return

    const controller = new AbortController()
    let active = true

    const current = () =>
      active &&
      !controller.signal.aborted &&
      useCompanyStore.getState().companyId === companyId

    void fetchModelPriceHistory(
      companyId, providerId, modelConfigId,
      page, PAGE_SIZE, controller.signal,
    ).then(result => {
      if (!current()) return

      if (
        result.available &&
        result.total > 0 &&
        page * PAGE_SIZE >= result.total
      ) {
        setPage(Math.floor((result.total - 1) / PAGE_SIZE))
        return
      }

      setState({ key: requestKey, data: result })
    }).catch(caught => {
      if (!current()) return

      setState({
        key: requestKey,
        error: caught instanceof Error
          ? caught.message
          : 'Unable to load price history.',
      })
    })

    return () => {
      active = false
      controller.abort()
    }
  }, [open, companyId, providerId, modelConfigId, page, requestKey])

  return (
    <details
      className="ai-price-history"
      onToggle={event => setOpen(event.currentTarget.open)}
    >
      <summary>Price history</summary>

      {open && (
        <div aria-busy={loading}>
          {loading && <p role="status">Loading history…</p>}

          {error && (
            <>
              <p role="alert">{error}</p>
              <Button
                variant="secondary"
                onClick={() => setRetry(value => value + 1)}
              >
                Retry
              </Button>
            </>
          )}

          {data && !data.available && (
            <p>Price history is not enabled for this environment.</p>
          )}

          {data?.available && (
            <>
              {data.total === 0 ? (
                <p>No recorded price changes.</p>
              ) : (
                <>
                  <ol className="ai-price-history-list">
                    {data.items.map(item => (
                      <li key={item.id}>
                        <strong>{changeLabels[item.changeType]}</strong>
                        <dl>
                          <div>
                            <dt>Time</dt>
                            <dd>{utcTime(item.changedAt)}</dd>
                          </div>
                          <div>
                            <dt>Actor</dt>
                            <dd>
                              {item.actorUserId ?? 'Not recorded'}
                            </dd>
                          </div>
                          <div>
                            <dt>Version</dt>
                            <dd>
                              {item.beforeVersion ?? '—'}
                              {' → '}
                              {item.afterVersion}
                            </dd>
                          </div>
                        </dl>

                        <details>
                          <summary>Saved changes</summary>
                          <h4>Before</h4>
                          <pre>{snapshotText(item.beforeSnapshot)}</pre>
                          <h4>After</h4>
                          <pre>{snapshotText(item.afterSnapshot)}</pre>
                        </details>
                      </li>
                    ))}
                  </ol>

                  <nav
                    className="ai-price-history-pagination"
                    aria-label="Price history pagination"
                  >
                    <Button
                      variant="secondary"
                      disabled={page === 0}
                      onClick={() => setPage(value => value - 1)}
                    >
                      Previous
                    </Button>
                    <span>
                      {page + 1} / {Math.ceil(data.total / PAGE_SIZE)}
                    </span>
                    <Button
                      variant="secondary"
                      disabled={(page + 1) * PAGE_SIZE >= data.total}
                      onClick={() => setPage(value => value + 1)}
                    >
                      Next
                    </Button>
                  </nav>
                </>
              )}

              <Button
                variant="secondary"
                onClick={() => setRetry(value => value + 1)}
              >
                Reload history
              </Button>
            </>
          )}

          <p className="ai-price-editor-note">
            Recorded changes only. Earlier changes are not backfilled.
            Historical usage costs stay unchanged.
          </p>
        </div>
      )}
    </details>
  )
}

function utcTime(value: string): string {
  return new Date(value).toISOString()
    .replace('T', ' ')
    .replace('Z', ' UTC')
}

function snapshotText(value: string | null): string {
  return value === null
    ? 'No previous price record'
    : JSON.stringify(JSON.parse(value), null, 2)
}