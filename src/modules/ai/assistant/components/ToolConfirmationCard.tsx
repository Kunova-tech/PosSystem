import { Button } from '@/components/ui/Button'
import { useId, useState } from 'react'
import './ToolConfirmationCard.css'

export function ToolConfirmationCard({ title, toolName, arguments: parameters, confirmLabel, cancelLabel,
  pendingLabel = 'Awaiting confirmation', parametersLabel = 'Call parameters',
  jsonLabel = 'View JSON',
  emptyLabel = 'No parameters', busy = false, onConfirm, onCancel }: {
  title: string; toolName: string; arguments: Record<string, unknown>
  confirmLabel: string; cancelLabel: string; onConfirm: () => void; onCancel: () => void
  pendingLabel?: string; parametersLabel?: string; jsonLabel?: string; notice?: string; emptyLabel?: string
  busy?: boolean
}) {
  const [jsonOpen, setJsonOpen] = useState(false)
  const jsonId = useId()
  return <section className="ai-mcp-confirmation ai-tool-approval" aria-label={title} aria-busy={busy}>
    <header className="ai-tool-approval__heading">
      <h3><span aria-hidden="true">◇</span> {toolName}</h3>
      <span className="ai-tool-approval__status">{busy && <span aria-hidden="true">◌</span>} {pendingLabel}</span>
    </header>
    <div className="ai-tool-approval__parameters" role="group" aria-label={parametersLabel}>
      {Object.keys(parameters).length === 0 ? <p>{emptyLabel}</p> : <dl>
        {Object.entries(parameters).map(([key, value]) => <div key={key}>
          <dt>{key}</dt>
          <dd>{typeof value === 'string' ? (value === '' ? '""' : value)
            : JSON.stringify(value, null, 2) ?? '—'}</dd>
        </div>)}
      </dl>}
    </div>
    <footer className="ai-tool-approval__footer">
      <button type="button" className="ai-tool-approval__json-toggle" aria-expanded={jsonOpen}
        aria-controls={jsonId} onClick={() => setJsonOpen(open => !open)}>{jsonLabel}</button>
      <div className="ai-tool-approval__actions">
        <Button variant="ghost" disabled={busy} onClick={onCancel}>{cancelLabel}</Button>
        <Button disabled={busy} onClick={onConfirm}>{confirmLabel}</Button>
      </div>
    </footer>
    <pre id={jsonId} hidden={!jsonOpen}>{JSON.stringify(parameters, null, 2)}</pre>
  </section>
}
