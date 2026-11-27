import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/TextField'
import type { AssistantModelOption } from '../services/settingsService'

export function CompanyDefaultModelSelection({ options, value, providerNames, disabled, onSelect, onBack }: {
  options: AssistantModelOption[]; value: string | null; providerNames: Record<string, string>; disabled: boolean
  onSelect: (id: string) => void; onBack: () => void
}) {
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const matches = options.filter(option => `${option.name} ${option.modelId} ${providerNames[option.providerId] ?? ''}`.toLowerCase().includes(needle))
  return <section className="ai-company-model-selection">
    <Button variant="ghost" disabled={disabled} onClick={onBack}>‹ Back to settings</Button>
    <h4>Choose company default</h4>
    <TextField autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder="Search models…" aria-label="Search company default models" disabled={disabled} />
    <div className="ai-company-model-selection__list" role="group" aria-label="Available company default models">
      {matches.map(option => <button key={option.id} type="button" className="ai-company-model-selection__option" aria-pressed={value === option.id} disabled={disabled} onClick={() => onSelect(option.id)}>
        <span><strong>{option.name}</strong><small>{providerNames[option.providerId] ?? 'Provider unavailable'}</small><small>{option.modelId}</small></span>
        {value === option.id ? <span aria-hidden>✓</span> : null}
      </button>)}
      {!matches.length ? <p role="status">No enabled models match.</p> : null}
    </div>
  </section>
}
