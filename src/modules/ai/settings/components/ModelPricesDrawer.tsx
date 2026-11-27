import { SearchField } from '@/components/ui/SearchField'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { SidebarSelect } from '@/components/navigation/SidebarSelect'
import { SettingsDrawer } from './SettingsDrawer'
import {
  fetchModelPrices,
  syncModelPrices,
  type ModelPriceItem,
  type PriceCatalogStatus,
} from '../services/modelPricesService'
import './ModelPricesDrawer.css'

const statusLabels: Record<PriceCatalogStatus, string> = {
  NOT_SYNCED: 'Not synced',
  BASIC: 'Basic token pricing',
  COMPLEX: 'Complex pricing',
  MISSING: 'Price unavailable',
  UNSUPPORTED: 'Unsupported pricing',
}

function money(value: string | null) {
  if (value === null) return '—'
  const trimmed = value.includes('.')
    ? value.replace(/0+$/, '').replace(/\.$/, '')
    : value

  return '$' + (trimmed === '0' ? '0.00' : trimmed)
}

function time(value: string | null) {
  return value === null
    ? '—'
    : value.replace('T', ' ').replace(/Z$/, ' UTC')
}

export function ModelPricesDrawer({
  companyId,
  providerId,
  providerName,
  onClose,
}: {
  companyId: string
  providerId: string
  providerName: string
  onClose: () => void
}) {
  const [items, setItems] = useState<ModelPriceItem[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [needsReload, setNeedsReload] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const sequence = useRef(0)
  const request = useRef<AbortController | null>(null)
  const mutation = useRef(false)

  const load = useCallback(async () => {
    const ticket = ++sequence.current
    request.current?.abort()

    const controller = new AbortController()
    request.current = controller

    setLoading(true)
    setError(null)

    try {
      const result = await fetchModelPrices(
        companyId, providerId, controller.signal,
      )

      if (ticket !== sequence.current) return

      setItems(result)
      setNeedsReload(false)
      setSelectedId(previous =>
        result.some(item => item.modelConfigId === previous)
          ? previous
          : result[0]?.modelConfigId ?? '',
      )
    } catch (caught) {
      if (ticket !== sequence.current) return

      setItems([])
      setError(
        caught instanceof Error
          ? caught.message
          : 'Unable to load model prices.',
      )
    } finally {
      if (ticket === sequence.current) setLoading(false)
    }
  }, [companyId, providerId])

  useEffect(() => {
    void load()

    return () => {
      sequence.current++
      request.current?.abort()
    }
  }, [load])

  async function synchronize() {
    if (mutation.current || loading || needsReload) return

    mutation.current = true
    const ticket = ++sequence.current
    request.current?.abort()

    const controller = new AbortController()
    request.current = controller

    setBusy(true)
    setError(null)
    setMessage(null)

    let saved = false

    try {
      const result = await syncModelPrices(
        companyId, providerId, controller.signal,
      )
      saved = true
      if (ticket === sequence.current) setNeedsReload(true)

      const refreshed = await fetchModelPrices(
        companyId, providerId, controller.signal,
      )

      if (ticket !== sequence.current) return

      setItems(refreshed)
      setNeedsReload(false)
      setSelectedId(previous =>
        refreshed.some(item => item.modelConfigId === previous)
          ? previous
          : refreshed[0]?.modelConfigId ?? '',
      )

      setMessage(
        `Updated ${result.total} models: ` +
        `${result.basic} basic, ${result.complex} complex, ` +
        `${result.missing} missing, ${result.unsupported} unsupported. ` +
        `${result.manualOverridesRetained} manual overrides retained.`,
      )
    } catch (caught) {
      if (ticket !== sequence.current) return

      const reason = caught instanceof Error
        ? caught.message
        : 'Price synchronization failed.'

      setError(saved
        ? `Prices were synchronized, but reloading failed. ` +
          `Reload to confirm before repeating the operation. ${reason}`
        : reason)
    } finally {
      mutation.current = false
      if (ticket === sequence.current) setBusy(false)
    }
  }

  const filtered = items.filter(item =>
    item.modelName.toLowerCase().includes(query.trim().toLowerCase()),
  )

  const selected =
    filtered.find(item => item.modelConfigId === selectedId) ??
    filtered[0]

  const pricing = selected?.pricing
  const manual = pricing?.priceMode === 'MANUAL'

  return <SettingsDrawer
    open
    title="Model prices"
    description={`${providerName} · USD per million tokens`}
    closeLabel="Close model prices"
    busy={busy}
    onClose={onClose}
    footer={<>
      <Button variant="secondary" disabled={busy} onClick={onClose}>
        Close
      </Button>
      <Button
        variant="secondary"
        disabled={busy || loading}
        onClick={() => {
          setMessage(null)
          void load()
        }}
      >
        Reload
      </Button>
      <Button
        disabled={busy || loading || needsReload || items.length === 0}
        onClick={() => void synchronize()}
      >
        {busy ? 'Updating…' : 'Update prices'}
      </Button>
    </>}
  >
    <div className="ai-model-prices">
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}

      <p className="ai-model-prices-note">
        Updating prices reads the Provider catalog. It does not enable
        models, send chat requests or recalculate historical costs.
      </p>

      {loading ? <p role="status">Loading prices…</p>
        : items.length === 0 ? <p>
          {error ? 'Pricing data is unavailable.' : 'No configured models.'}
        </p> : <>
          <SearchField
            aria-label="Search model prices"
            placeholder="Search model names…"
            value={query}
            disabled={busy}
            onChange={event => setQuery(event.target.value)}
          />

          {filtered.length === 0 ? <p>No matching models.</p> : <>
            <SidebarSelect
              menuPortal
              id="model-price-selection"
              label="Model"
              value={selected?.modelConfigId ?? ''}
              options={filtered.map(item => ({
                value: item.modelConfigId,
                label: item.modelName,
              }))}
              onChange={setSelectedId}
              disabled={busy}
            />

            {selected && pricing && <section>
              <h3>{selected.modelName}</h3>

              <dl className="ai-model-prices-values">
                <div>
                  <dt>Price mode</dt>
                  <dd>{manual ? 'Manual override' : 'Automatic'}</dd>
                </div>
                <div>
                  <dt>Catalog status</dt>
                  <dd>{statusLabels[pricing.catalogStatus]}</dd>
                </div>
                <div>
                  <dt>Input / 1M tokens</dt>
                  <dd>{money(manual
                    ? pricing.manualInputUsdPerMillion
                    : pricing.autoInputUsdPerMillion)}</dd>
                </div>
                <div>
                  <dt>Output / 1M tokens</dt>
                  <dd>{money(manual
                    ? pricing.manualOutputUsdPerMillion
                    : pricing.autoOutputUsdPerMillion)}</dd>
                </div>
                <div>
                  <dt>Catalog source</dt>
                  <dd>{pricing.catalogSource === 'OPENROUTER'
                    ? 'OpenRouter'
                    : pricing.catalogSource ?? '—'}</dd>
                </div>
                <div>
                  <dt>Catalog checked</dt>
                  <dd>{time(pricing.catalogCheckedAt)}</dd>
                </div>
                <div>
                  <dt>Last sync</dt>
                  <dd>{pricing.lastSyncStatus === 'NOT_SYNCED'
                    ? 'Not synced'
                    : pricing.lastSyncStatus === 'FAILED'
                      ? 'Failed'
                      : 'Succeeded'}</dd>
                </div>
                <div>
                  <dt>Last attempt</dt>
                  <dd>{time(pricing.lastSyncAttemptAt)}</dd>
                </div>
              </dl>

              {pricing.lastSyncStatus === 'FAILED' && <p role="alert">
                The last refresh failed. The previous saved prices
                and their original checked time are retained.
              </p>}

              {['COMPLEX', 'UNSUPPORTED'].includes(
                pricing.catalogStatus,
              ) && <p className="ai-model-prices-note">
                Base rates do not establish the full request cost.
                Complete estimation is not supported for this pricing.
                Platform-reported costs can still be recorded.
              </p>}

              {pricing.catalogStatus === 'MISSING' &&
                !manual && <p className="ai-model-prices-note">
                  No usable catalog price was found. This does not mean
                  the model is free.
                </p>}

              {pricing.catalogStatus === 'NOT_SYNCED' &&
                !manual && <p className="ai-model-prices-note">
                  Prices have not been synchronized.
                </p>}
            </section>}
          </>}
        </>}
    </div>
  </SettingsDrawer>
}
