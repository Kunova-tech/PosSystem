import { Button } from '@/components/ui/Button'
import { SettingsDrawer } from './SettingsDrawer'
import { modelPriceExplanation } from '../services/modelPriceExplanation'
import type { ModelPriceItem } from '../services/modelPricesService'
import './ModelPriceEditor.css'
import './ModelPriceDetails.css'

const statusLabels: Record<string, string> = {
  NOT_SYNCED: 'Not synced',
  BASIC: 'Basic',
  COMPLEX: 'Complex',
  MISSING: 'Missing',
  UNSUPPORTED: 'Unsupported',
}

export function ModelPriceDetails({
  providerName,
  item,
  onClose,
}: {
  providerName: string
  item: ModelPriceItem
  onClose: () => void
}) {
  const pricing = item.pricing
  const complex = ['COMPLEX', 'UNSUPPORTED'].includes(
    pricing.catalogStatus,
  )

  return (
    <SettingsDrawer
      open
      title={item.modelName}
      description={providerName}
      closeLabel="Close price details"
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="ai-price-editor ai-price-details">
        <section
          className="ai-price-editor-rates"
          aria-label="Catalog token rates"
        >
          <div className="ai-price-details-heading">
            <div>
              <h3>Catalog token rates</h3>
              <span className="ai-price-editor-note">USD / 1M tokens</span>
            </div>
            <span className="ai-price-details-status">
              {statusLabels[pricing.catalogStatus]}
            </span>
          </div>
          <div className="ai-price-editor-rate-grid">
            <div>
              <span>Input</span>
              <strong>{displayPrice(pricing.autoInputUsdPerMillion)}</strong>
            </div>
            <div>
              <span>Output</span>
              <strong>{displayPrice(pricing.autoOutputUsdPerMillion)}</strong>
            </div>
          </div>
          {(pricing.autoInputUsdPerMillion === null || pricing.autoOutputUsdPerMillion === null) && (
            <p className="ai-price-editor-note">
              Unavailable rates are shown as —, not zero.
            </p>
          )}
        </section>

        <section
          className="ai-price-editor-explanation"
          aria-label="Pricing explanation"
        >
          <h3>
            {pricing.catalogStatus === 'COMPLEX'
              ? 'Additional pricing applies'
              : pricing.catalogStatus === 'UNSUPPORTED'
                ? 'Pricing not supported'
                : 'Pricing availability'}
          </h3>
          <p>{complex
            ? 'These token rates do not represent the full cost.'
            : modelPriceExplanation(pricing)}</p>
          <details>
            <summary>Billing details</summary>
            {complex && <p>{modelPriceExplanation(pricing)}</p>}
            <p>
              Platform-reported costs take priority. Estimates require
              supported catalog pricing and sufficient usage data.
              Otherwise, the cost remains unknown.
            </p>
          </details>
        </section>

        <section
          className="ai-price-editor-sync"
          aria-label="Catalog synchronization"
        >
          <dl>
            <div>
              <dt>Catalog sync</dt>
              <dd>
                {pricing.lastSyncStatus === 'SUCCEEDED'
                  ? '✓ Succeeded'
                  : pricing.lastSyncStatus === 'FAILED'
                    ? 'Failed'
                    : 'Not synced'}
              </dd>
            </div>
            <div>
              <dt>Last checked</dt>
              <dd>{utcTime(pricing.catalogCheckedAt)}</dd>
            </div>
          </dl>

          {pricing.lastSyncStatus === 'FAILED' && (
            <p className="ai-price-editor-sync-warning" role="note">
              The latest sync failed. Any previously saved catalog snapshot
              has been retained; check its timestamp before using it.
            </p>
          )}

          <details>
            <summary>Sync details</summary>
            <dl>
              <div>
                <dt>Catalog source</dt>
                <dd>
                  {pricing.catalogSource === 'OPENROUTER'
                    ? 'OpenRouter'
                    : pricing.catalogSource ?? 'Not available'}
                </dd>
              </div>
              <div>
                <dt>Last sync attempt</dt>
                <dd>{utcTime(pricing.lastSyncAttemptAt)}</dd>
              </div>
            </dl>
            <p>
              Catalog prices update when Sync prices is run.
            </p>
          </details>
        </section>

        <p className="ai-price-editor-note">
          Catalog updates affect future eligible estimates.
          Historical usage costs stay unchanged.
        </p>
      </div>
    </SettingsDrawer>
  )
}

function displayPrice(value: string | null): string {
  if (value === null) return '—'

  const compact = value.includes('.')
    ? value.replace(/0+$/, '').replace(/\.$/, '')
    : value

  return `$${compact || '0'}`
}

function utcTime(value: string | null): string {
  if (!value) return 'Not available'

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not available'

  return date.toISOString().slice(0, 19).replace('T', ' ') + ' UTC'
}
