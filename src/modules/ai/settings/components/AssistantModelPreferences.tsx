import { useEffect, useState } from 'react'
import { Drawer } from '@/components/ui/Drawer'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/TextField'
import { CompanyDefaultModelSelection } from './CompanyDefaultModelSelection'
import { fetchCompanyModels, availableCompanyModelOptions, type AssistantModelOption } from '../services/settingsService'
import { fetchModelPreferences, saveModelPreferences, type ModelPreferences } from '../services/modelPreferencesService'
import type { AiModel, AiProvider } from '../types/settings'

export function AssistantModelPreferences({ companyId, open, onClose }: { companyId: string; open: boolean; onClose: () => void }) {
  const [preferences, setPreferences] = useState<ModelPreferences | null>(null)
  const [options, setOptions] = useState<AssistantModelOption[]>([])
  const [catalog, setCatalog] = useState<{ items: AiModel[]; providers: AiProvider[] }>({ items: [], providers: [] })
  const [query, setQuery] = useState('')
  const [choosingDefault, setChoosingDefault] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const [addingRecommendations, setAddingRecommendations] = useState(false)
  useEffect(() => {
    if (!open) return
    let active = true
    setLoading(true); setPreferences(null); setError(''); setQuery(''); setChoosingDefault(false); setAddingRecommendations(false)
    void Promise.all([fetchModelPreferences(companyId), fetchCompanyModels(companyId)]).then(([prefs, models]) => {
      if (!active) return
      setPreferences(prefs); setCatalog(models); setOptions(availableCompanyModelOptions(models.providers, models.items))
    }).catch(caught => { if (active) setError(caught instanceof Error ? caught.message : 'Unable to load model preferences.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [companyId, open, attempt])

  async function save() {
    if (!preferences || busy) return
    setBusy(true); setError('')
    try { await saveModelPreferences(preferences); onClose() }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to save preferences. Reload and try again.') }
    finally { setBusy(false) }
  }
  function remove(id: string) {
    if (preferences) setPreferences({ ...preferences, recommendedModelConfigIds: preferences.recommendedModelConfigIds.filter(value => value !== id) })
  }
  function labelFor(id: string) {
    const existing = catalog.items.find(item => item.id === id)
    const provider = catalog.providers.find(item => item.id === existing?.providerId)
    return existing ? `${existing.name} (${provider?.name ?? 'Provider unavailable'})` : `Deleted model (${id.slice(0, 8)}…)`
  }
  const defaultUnavailable = Boolean(preferences?.defaultModelConfigId && !options.some(option => option.id === preferences.defaultModelConfigId))
  const ids = preferences?.recommendedModelConfigIds ?? []
  const needle = query.trim().toLowerCase()
  const matches = options.filter(option => `${option.name} ${option.modelId} ${catalog.providers.find(provider => provider.id === option.providerId)?.name ?? ''}`.toLowerCase().includes(needle))
  return <Drawer open={open} title="Assistant settings" description="Choose the company default and up to six recommended models." closeLabel="Close Assistant settings" busy={busy} onClose={onClose}
    footer={<><Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button><Button disabled={choosingDefault || addingRecommendations || busy || loading || !preferences?.storageReady || defaultUnavailable || ids.some(id => !options.some(option => option.id === id))} onClick={() => void save()}>{busy ? 'Saving…' : 'Save settings'}</Button></>}>
    <div className="ai-model-preferences-drawer">
      {loading ? <p role="status">Loading company models…</p> : null}
      {error ? <div role="alert"><p>{error}</p><Button variant="secondary" disabled={busy} onClick={() => setAttempt(value => value + 1)}>Reload settings</Button></div> : null}
      {preferences && !preferences.storageReady ? <p role="alert">Run AI database migration 003 before saving company preferences.</p> : null}
      {choosingDefault ? <CompanyDefaultModelSelection options={options} value={preferences?.defaultModelConfigId ?? null} providerNames={Object.fromEntries(catalog.providers.map(provider => [provider.id, provider.name]))} disabled={busy || loading || !preferences?.storageReady}
        onBack={() => setChoosingDefault(false)} onSelect={id => { if (preferences) { setPreferences({ ...preferences, defaultModelConfigId: id }); setChoosingDefault(false) } }} /> : addingRecommendations ? <section className="ai-model-recommendation-selection">
          <h4>Choose recommended models <span>{ids.length} / 6</span></h4>
          <TextField autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder="Search by model name or ID…" aria-label="Search enabled models to recommend" disabled={busy || loading || !preferences?.storageReady} />
          <div className="ai-model-recommendation-search-heading"><small>{matches.length} matches</small><Button variant="ghost" disabled={busy} onClick={() => { setAddingRecommendations(false); setQuery('') }}>Done</Button></div>
          <div className="ai-model-recommendation-results">{matches.slice(0, 20).map(option => {
            const selected = ids.includes(option.id)
            return <div key={option.id} className={selected ? 'is-selected' : ''}><span><strong title={`${option.name} · ${option.modelId}`}>{option.name}</strong><small>{catalog.providers.find(provider => provider.id === option.providerId)?.name ?? 'Provider unavailable'}</small></span><Button variant="ghost" disabled={busy || loading || !preferences?.storageReady || selected || ids.length >= 6} aria-label={selected ? `${option.label} selected` : `Add ${option.label} to recommendations`} onClick={() => {
              setPreferences(current => !current || current.recommendedModelConfigIds.length >= 6 || current.recommendedModelConfigIds.includes(option.id) ? current : { ...current, recommendedModelConfigIds: [...current.recommendedModelConfigIds, option.id] })
            }}>{selected ? '✓ Selected' : '＋'}</Button></div>
          })}{!matches.length ? <p role="status">No enabled models match.</p> : matches.length > 20 ? <p>Showing 20 matches. Refine your search.</p> : null}</div>
        </section> : <>
      <section><h4>Company default</h4><p>Used for new chats. Unavailable defaults are never replaced automatically.</p>
        <div className="ai-company-default-card">
          <div><strong title={preferences?.defaultModelConfigId ? labelFor(preferences.defaultModelConfigId) : undefined}>{catalog.items.find(model => model.id === preferences?.defaultModelConfigId)?.name ?? (preferences?.defaultModelConfigId ? labelFor(preferences.defaultModelConfigId) : 'No company default')}</strong>
            <small>{preferences?.defaultModelConfigId ? catalog.providers.find(provider => provider.id === catalog.items.find(model => model.id === preferences.defaultModelConfigId)?.providerId)?.name ?? 'Provider unavailable' : 'Choose a default model for new chats.'}</small></div>
          <Button variant="ghost" disabled={busy || loading || !preferences?.storageReady} onClick={() => setChoosingDefault(true)}>Change ›</Button>
        </div>
        {preferences?.defaultModelConfigId ? <Button variant="ghost" disabled={busy || loading || !preferences.storageReady} onClick={() => setPreferences({ ...preferences, defaultModelConfigId: null })}>Clear default model</Button> : null}
        {defaultUnavailable ? <p role="alert">{labelFor(preferences!.defaultModelConfigId!)} is unavailable. Choose a replacement or select No company default.</p> : null}
      </section>
      <section className="ai-model-recommendations-section"><h4>Recommended models <div className="ai-model-recommendation-actions"><span>{ids.length} / 6</span><Button variant="ghost" aria-label="Add recommended models" title={ids.length >= 6 ? "Six models selected. Remove one to add another." : "Add models"} disabled={busy || loading || !preferences?.storageReady || ids.length >= 6} onClick={() => { setQuery(''); setAddingRecommendations(true) }}>＋</Button></div></h4><p>Shown first in the model menu. Other enabled models remain under Browse all.</p>
        <div className="ai-model-recommendations-content">
        <ul className="ai-model-recommendation-list">{ids.map(id => {
          const available = options.find(option => option.id === id)
          const model = catalog.items.find(item => item.id === id)
          const provider = catalog.providers.find(item => item.id === model?.providerId)
          return <li key={id} className={available ? '' : 'is-unavailable'}><div><strong title={model ? `${model.name} · ${provider?.name ?? 'Provider unavailable'} · ${model.modelId}` : labelFor(id)}>{model?.name ?? labelFor(id)}</strong>{catalog.items.some(other => other.id !== id && other.name === model?.name) ? <small className="ai-model-recommendation-provider">{provider?.name ?? 'Provider unavailable'}</small> : null}{!available ? <small className="ai-model-recommendation-unavailable">Unavailable</small> : null}</div><Button variant="ghost" disabled={busy} onClick={() => remove(id)} aria-label={`Remove ${available?.label ?? labelFor(id)} from recommendations`}>×</Button></li>
        })}</ul>
        {!ids.length ? <p>No recommendations selected.</p> : null}

        </div>
      </section>
      </>}
    </div>
  </Drawer>
}
