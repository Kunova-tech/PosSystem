import { useEffect, useRef, useState } from 'react'
import { useCompanyStore } from '@/stores/companyStore'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/TextField'
import { SidebarSelect } from '@/components/navigation/SidebarSelect'
import { SettingsDrawer } from './SettingsDrawer'
import { modelPriceExplanation } from '../services/modelPriceExplanation'
import { ModelPriceHistory } from './ModelPriceHistory'
import './ModelPriceEditor.css'
import {
  saveModelPrice,
  type ModelPriceItem,
  type ModelPricing,
  type PriceMode,
} from '../services/modelPricesService'

export function ModelPriceEditor({
  companyId,
  providerId,
  providerName,
  item,
  onClose,
  onSaved,
  onReload,
}: {
  companyId: string
  providerId: string
  providerName: string
  item: ModelPriceItem
  onClose: () => void
  onSaved: (pricing: ModelPricing) => void
  onReload: () => void
}) {
  const pricing = item.pricing
  const [mode, setMode] = useState<PriceMode>(pricing.priceMode)
  const [input, setInput] = useState(
    compactPrice(pricing.manualInputUsdPerMillion ?? ''),
  )
  const [output, setOutput] = useState(
    compactPrice(pricing.manualOutputUsdPerMillion ?? ''),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reloadRequired, setReloadRequired] = useState(false)
  const mutation = useRef(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const current = () => mounted.current && useCompanyStore.getState().companyId === companyId

  const complex = ['COMPLEX', 'UNSUPPORTED'].includes(
    pricing.catalogStatus,
  )
  const validAmount = (value: string) =>
    /^\d{1,18}(?:\.\d{1,12})?$/.test(value.trim())
  const dirty = mode !== pricing.priceMode || (mode === 'MANUAL' && (
    compactPrice(input) !== compactPrice(pricing.manualInputUsdPerMillion ?? '') ||
    compactPrice(output) !== compactPrice(pricing.manualOutputUsdPerMillion ?? '')
  ))

  async function save() {
    if (mutation.current || reloadRequired || !dirty || !current()) return

    if (
      mode === 'MANUAL' &&
      (!validAmount(input) || !validAmount(output))
    ) {
      setError(
        'Enter both non-negative prices, with up to 12 decimal places.',
      )
      return
    }

    mutation.current = true
    setBusy(true)
    setError(null)

    try {
      const result = await saveModelPrice(
        companyId,
        providerId,
        item.modelConfigId,
        {
          priceMode: mode,
          inputUsdPerMillion: mode === 'MANUAL'
            ? input.trim()
            : null,
          outputUsdPerMillion: mode === 'MANUAL'
            ? output.trim()
            : null,
          expectedVersion: pricing.version,
        },
      )

      if (current()) onSaved(result)
    } catch (caught) {
      if (!current()) return
      setError(
        (caught instanceof Error
          ? caught.message
          : 'Unable to save pricing.') +
        ' Reload the latest prices before saving again.',
      )
      setReloadRequired(true)
    } finally {
      mutation.current = false
      if (current()) setBusy(false)
    }
  }

  return (
    <SettingsDrawer
      open
      title={item.modelName}
      description={`${providerName} · USD / 1M tokens`}
      closeLabel="Close price editor"
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </Button>
          {reloadRequired ? (
            <Button onClick={onReload}>
              Reload latest prices
            </Button>
          ) : (
            <Button disabled={busy || !dirty} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save'}
            </Button>
          )}
        </>
      }
    >
      <div className="ai-price-editor">
        {error && <p role="alert">{error}</p>}
        <SidebarSelect
          id="model-price-edit-mode"
          label="Price mode"
          value={mode}
          options={[
            { value: 'AUTO', label: 'Automatic' },
            { value: 'MANUAL', label: 'Manual override' },
          ]}
          onChange={value => setMode(value as PriceMode)}
          disabled={busy || reloadRequired}
        />

        <section className="ai-price-editor-rates" aria-label="Token rates">
          <h3>{mode === 'MANUAL' ? 'Manual token rates' : 'Catalog token rates'}</h3>
          <div className="ai-price-editor-rate-grid">
            {mode === 'MANUAL' ? <>
              <label>Input
                <TextField type="text" inputMode="decimal" value={input}
                  disabled={busy || reloadRequired} onChange={event => setInput(event.target.value)} />
              </label>
              <label>Output
                <TextField type="text" inputMode="decimal" value={output}
                  disabled={busy || reloadRequired} onChange={event => setOutput(event.target.value)} />
              </label>
            </> : <>
              <div><span>Input</span><strong>{displayPrice(pricing.autoInputUsdPerMillion)}</strong></div>
              <div><span>Output</span><strong>{displayPrice(pricing.autoOutputUsdPerMillion)}</strong></div>
            </>}
          </div>
          <p className="ai-price-editor-note">{mode === 'AUTO'
            ? 'Uses eligible saved catalog prices. Save does not sync the catalog.'
            : 'Both rates are required. Save applies your manual override.'}</p>
        </section>

        <section className="ai-price-editor-explanation" aria-label="Catalog pricing explanation">
          <h3>{complex ? 'Additional pricing applies' : 'Pricing availability'}</h3>
          {complex ? <>
            <p>These input/output rates do not represent the full cost. Platform-reported costs take priority.</p>
            <details><summary>Pricing details</summary>
              <p>{modelPriceExplanation(pricing)}</p>
              <p>Manual token rates alone do not enable estimation for complex pricing. Automatic estimation is limited to supported pricing conditions.</p>
            </details>
          </> : <p>{modelPriceExplanation(pricing)}</p>}
          {mode === 'AUTO' && ['MISSING', 'NOT_SYNCED'].includes(pricing.catalogStatus) &&
            <p>No eligible automatic price is available. Missing prices do not mean the model is free.</p>}
        </section>

        <section className="ai-price-editor-sync" aria-label="Saved pricing information">
          <dl>
            <div><dt>Catalog sync</dt><dd>{pricing.lastSyncStatus === 'SUCCEEDED'
              ? '✓ Succeeded' : pricing.lastSyncStatus === 'FAILED' ? 'Failed' : 'Not synced'}</dd></div>
            <div><dt>Checked</dt><dd>{pricingUtcTime(pricing.catalogCheckedAt)}</dd></div>
          </dl>
          {pricing.lastSyncStatus === 'FAILED' && <p className="ai-price-editor-sync-warning" role="note">
            The latest sync failed. Any previously saved catalog snapshot has been retained; check its timestamp before using it.
          </p>}
          <details><summary>Sync details</summary>
            <dl>
              <div><dt>Catalog source</dt><dd>{pricing.catalogSource === 'OPENROUTER' ? 'OpenRouter' : pricing.catalogSource ?? 'Not available'}</dd></div>
              <div><dt>Last sync attempt</dt><dd>{pricingUtcTime(pricing.lastSyncAttemptAt)}</dd></div>
              <div><dt>Saved mode</dt><dd>{pricing.priceMode === 'MANUAL' ? 'Manual override' : 'Automatic catalog'}</dd></div>
            </dl>
            <p>Catalog prices update when Sync prices is run. Mode changes take effect after Save.</p>
          </details>
        </section>
        <ModelPriceHistory
          key={JSON.stringify([
            companyId,
            providerId,
            item.modelConfigId,
            pricing.version,
          ])}
          companyId={companyId}
          providerId={providerId}
          modelConfigId={item.modelConfigId}
        />
        <p className="ai-price-editor-note">Changes affect future estimates. Historical costs stay unchanged.</p>
      </div>
    </SettingsDrawer>
  )
}

function compactPrice(value: string): string {
  const trimmed = value.trim()
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return trimmed
  const [integer, fraction = ''] = trimmed.split('.')
  const digits = fraction.replace(/0+$/, '')
  return integer.replace(/^0+(?=\d)/, '') + (digits ? `.${digits}` : '')
}

function displayPrice(value: string | null): string {
  return value == null ? '—' : `$${compactPrice(value)}`
}

function pricingUtcTime(value: string | null): string {
  if (!value) return 'Not available'

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not available'

  return date.toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
}
