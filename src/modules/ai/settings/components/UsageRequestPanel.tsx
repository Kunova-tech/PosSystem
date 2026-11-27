import { SearchField } from '@/components/ui/SearchField'
import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/Button'
import { TablePanel } from '@/components/ui/TablePanel'
import { SettingsDrawer } from './SettingsDrawer'
import { ModelsPagination } from './ModelsPagination'
import { useUsagePagination } from '../hooks/useUsagePagination'
import {
  fetchCompanyUsageRequests, fetchCompanyUsageRequest, exactUsageUsd, usageCostSource, usageOutcome,
  type UsageRequestPage, type UsageRequestDetail, type UsageRequestRound
} from '../services/usageRequestsService'

export const companyCostExplanation = 'Known cost includes only requests with complete costs; requests with incomplete costs are counted separately. Amounts are not a final invoice.'

export function UsageRequestPanel({ companyId, start, end, exportSlot, viewSwitch, active = true }: {
  companyId: string; start: string; end: string; exportSlot: HTMLDivElement | null; viewSwitch: ReactNode; active?: boolean
}) {
  const [query, setQuery] = useState('')
  const filterKey = JSON.stringify([companyId, start, end, query.trim()])
  const [result, setResult] = useState<{ filterKey: string; key: string; data: UsageRequestPage } | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const [selection, setSelection] = useState<{ filterKey: string; id: string } | null>(null)
  const matching = result?.filterKey === filterKey ? result.data : null
  const { tableRef, rows, pagination } = useUsagePagination(matching?.items ?? [], loading, filterKey, matching?.total ?? 0)
  const { currentPage, effectivePageSize } = pagination
  const requestKey = JSON.stringify([filterKey, currentPage, effectivePageSize, attempt])
  const ready = result?.key === requestKey
  const selectedId = selection?.filterKey === filterKey ? selection.id : null

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    let pending = true
    setLoading(true)
    setFailure(null)
    void fetchCompanyUsageRequests(companyId, start, end, query.trim(), currentPage, effectivePageSize, controller.signal)
      .then(data => { if (pending) setResult({ filterKey, key: requestKey, data }) })
      .catch(() => { if (pending) setFailure(requestKey) })
      .finally(() => { if (pending) setLoading(false) })
    return () => { pending = false; controller.abort() }
  }, [active, companyId, start, end, query, currentPage, effectivePageSize, filterKey, requestKey])

  const failed = failure === requestKey
  const visibleRows = ready && !failed ? rows : []
  return <TablePanel className={`ai-usage-breakdown ai-usage-breakdown--requests${pagination.pageSize === 0 ? ' is-auto-pagination' : ''}`}>
    <header className="ai-usage-breakdown-heading ai-usage-inspection-heading">
      <div className="ai-usage-view-title"><h3>Usage</h3>{viewSwitch}</div>
      <div className="ai-usage-header-search"><SearchField value={query} maxLength={128}
        placeholder="Search model or user name…" aria-label="Search usage requests"
        onChange={event => { setQuery(event.target.value); setSelection(null) }} /></div>
    </header>
    {active && exportSlot && createPortal(<Button variant="secondary" disabled title="Request detail export is not available yet.">Export</Button>, exportSlot)}
    <div className="console-table-wrap" ref={tableRef} tabIndex={0} aria-label="Scrollable usage requests">
      <table className="console-table ai-usage-table ai-usage-request-table">
        <thead><tr><th>Time (UTC)</th><th>Model</th><th>User</th><th>Input / Output</th><th>Cost (USD)</th><th>Source</th><th>Status</th></tr></thead>
        <tbody>{visibleRows.map(row => <tr key={row.usageRequestId}>
          <td><button type="button" className="ai-usage-row-link" onClick={() => setSelection({ filterKey, id: row.usageRequestId })}
            aria-label={`View usage at ${utcTime(row.startedAt)}`} title={utcTime(row.startedAt)}>{utcTime(row.startedAt)}</button></td>
          <td>
            <button
              type="button"
              className="ai-usage-row-link ai-usage-model-link"
              onClick={() => setSelection({
                filterKey,
                id: row.usageRequestId,
              })}
              aria-label={`View usage details for ${row.modelName ?? 'this model'} at ${utcTime(row.startedAt)}`}
              title={`${row.modelName ?? 'Model name unavailable'} · View request details`}
            >
              {row.modelName ?? 'Model name unavailable'}
            </button>
          </td>
          <td title={row.userName ?? undefined}><span className="ai-usage-request-user">{row.userName ?? 'User name unavailable'}</span></td>
          <td>{row.inputTokens ?? '—'}{row.inputTokens != null && !row.inputTokensComplete ? ' (partial)' : ''} / {row.outputTokens ?? '—'}{row.outputTokens != null && !row.outputTokensComplete ? ' (partial)' : ''}</td>
          <td>{row.costKnown ? exactUsageUsd(row.costUsd) : 'Unknown'}</td>
          <td>{usageCostSource(row.costSource)}</td><td>{usageOutcome(row.outcome)}</td>
        </tr>)}{visibleRows.length === 0 && <tr><td colSpan={7} role={failed ? 'alert' : 'status'}>
          {failed ? <>Unable to load usage requests. <Button variant="ghost" onClick={() => setAttempt(value => value + 1)}>Retry</Button></>
            : !ready ? 'Loading usage requests…' : query.trim() ? 'No matching usage requests.' : 'No usage recorded for this period.'}
        </td></tr>}</tbody>
      </table>
    </div>
    <ModelsPagination id="usage-request-pagination" pagesLabel="Usage request pages" {...pagination} />
    {active && selectedId && <UsageRequestDrawer key={JSON.stringify([companyId, selectedId])} companyId={companyId}
      id={selectedId} onClose={() => setSelection(null)} />}
  </TablePanel>
}

function utcTime(value: string | null) { return value == null ? '—' : value.replace('T', ' ').replace(/Z$/, '') }

export function UsageRequestDrawer({ companyId, id, onClose }: { companyId: string; id: string; onClose: () => void }) {
  const [result, setResult] = useState<{ key: string; detail: UsageRequestDetail | null } | null>(null)
  const key = JSON.stringify([companyId, id])
  useEffect(() => {
    const controller = new AbortController()
    let active = true
    void fetchCompanyUsageRequest(companyId, id, controller.signal)
      .then(detail => { if (active) setResult({ key, detail }) })
      .catch(() => { if (active) setResult({ key, detail: null }) })
    return () => { active = false; controller.abort() }
  }, [companyId, id, key])
  const current = result?.key === key ? result : null
  const detail = current?.detail
  const row = detail?.request
  return <SettingsDrawer open title="Usage request details" description="Saved request and per-round usage. No chat content is read."
    onClose={onClose} closeLabel="Close usage request details">
    {!row || !detail ? <p role={current ? 'alert' : 'status'}>{current ? 'Unable to load this usage request.' : 'Loading request details…'}</p> : <>
      <section className="ai-usage-request-summary" aria-label="Request cost summary">
        <strong className="ai-usage-request-amount">{row.costKnown ? exactUsageUsd(row.costUsd) : 'Unknown / incomplete'}</strong>
        <p>{usageCostSource(row.costSource)} · {usageOutcome(row.outcome)}</p>
        {row.errorCode && <p>{row.errorCode}</p>}
        <dl className="ai-usage-summary-stats">
          <div><dt>Input</dt><dd>{row.inputTokens ?? 'Unknown'}{row.inputTokens != null && !row.inputTokensComplete ? ' (partial)' : ''}</dd></div>
          <div><dt>Output</dt><dd>{row.outputTokens ?? 'Unknown'}{row.outputTokens != null && !row.outputTokensComplete ? ' (partial)' : ''}</dd></div>
          <div><dt>Rounds</dt><dd>{row.roundCount}</dd></div>
        </dl>
      </section>
      <dl className="ai-usage-detail-values ai-usage-request-metadata">
        <div><dt>Model</dt><dd>{row.modelName ?? 'Model name unavailable'}</dd></div>
        <div><dt>Provider</dt><dd>{row.providerName ?? 'Provider name unavailable'}</dd></div>
        <div><dt>User</dt><dd>{row.userName ?? 'User name unavailable'}</dd></div>
        <div><dt>Agent</dt><dd>{row.agentName ?? (row.agentId == null ? 'Unassigned agent' : 'Agent name unavailable')}</dd></div>
        <div><dt>Started (UTC)</dt><dd title={utcTime(row.startedAt)}>{compactUtcTime(row.startedAt)}</dd></div>
        <div><dt>Finished (UTC)</dt><dd title={utcTime(row.finishedAt)}>{compactUtcTime(row.finishedAt)}</dd></div>
      </dl>
      {detail.rounds.length === 0 && <p>No model rounds recorded. This does not mean the cost was zero.</p>}
      {detail.rounds.map(round => renderUsageRound(round, detail.rounds.length === 1))}
    </>}
  </SettingsDrawer>
}

function compactUtcTime(value: string | null) {
  return utcTime(value).replace(/\.\d+$/, '')
}

function renderUsageRound(round: UsageRequestRound, single: boolean) {
  const estimated = round.costSource === 'ESTIMATED' && round.estimatedCostUsd != null
  const cacheWrite = round.estimateMethod === 'CACHE_WRITE'
  const cached = round.estimateMethod === 'CACHE_READ' || cacheWrite
  const basic = round.estimateMethod == null || round.estimateMethod === 'BASIC'
  const complete = round.inputTokens != null && round.outputTokens != null &&
    round.inputPriceUsdPerMillion != null &&
    round.outputPriceUsdPerMillion != null &&
    (!cached || (
      round.cacheReadTokens != null &&
      round.cacheReadPriceUsdPerMillion != null
    )) &&
    (!cacheWrite || (
      round.cacheWriteTokens != null &&
      round.cacheWritePriceUsdPerMillion != null
    ))
  return <details key={round.round} className="ai-usage-round-card" open={single}>
    <summary><span>Round {round.round}<small>{usageCostSource(round.costSource)}</small></span><strong>{exactUsageUsd(round.costUsd)}</strong></summary>
    <div className="ai-usage-round-body">
      <h5>Token usage</h5>
      <dl className="ai-usage-detail-values">
        <div><dt>Input</dt><dd>{round.inputTokens ?? 'Unknown'}</dd></div>
        <div><dt>Output</dt><dd>{round.outputTokens ?? 'Unknown'}</dd></div>
      </dl>
      {estimated && <>
        <h5>Saved unit prices <small>USD / 1M tokens</small></h5>
        <dl className="ai-usage-detail-values">
          <div><dt>Input</dt><dd>{round.inputPriceUsdPerMillion == null ? 'Not available' : exactUsageUsd(round.inputPriceUsdPerMillion)}</dd></div>
          <div><dt>Output</dt><dd>{round.outputPriceUsdPerMillion == null ? 'Not available' : exactUsageUsd(round.outputPriceUsdPerMillion)}</dd></div>
          {cached && <div><dt>Cache read</dt><dd>{round.cacheReadPriceUsdPerMillion == null ? 'Not available' : exactUsageUsd(round.cacheReadPriceUsdPerMillion)}</dd></div>}
          {cacheWrite && <div><dt>Cache write</dt><dd>{round.cacheWritePriceUsdPerMillion == null ? 'Not available' : exactUsageUsd(round.cacheWritePriceUsdPerMillion)}</dd></div>}
        </dl>
        <h5>Cost calculation</h5>
        {complete && (cached || basic) ? <div className="ai-usage-formula">
          <div><span>{cached ? 'Uncached input' : 'Input'}</span><span>{cacheWrite ? `(${round.inputTokens} − ${round.cacheReadTokens} − ${round.cacheWriteTokens})` : cached ? `(${round.inputTokens} − ${round.cacheReadTokens})` : round.inputTokens} × {exactUsageUsd(round.inputPriceUsdPerMillion)} / 1M</span></div>
          {cached && <div><span>Cache read</span><span>{round.cacheReadTokens} × {exactUsageUsd(round.cacheReadPriceUsdPerMillion ?? null)} / 1M</span></div>}
          {cacheWrite && <div><span>Cache write</span><span>{round.cacheWriteTokens} × {exactUsageUsd(round.cacheWritePriceUsdPerMillion ?? null)} / 1M</span></div>}
          <div><span>Output</span><span>{round.outputTokens} × {exactUsageUsd(round.outputPriceUsdPerMillion)} / 1M</span></div>
        </div> : <p>Estimate formula unavailable: saved snapshot is incomplete or unsupported.</p>}
        <div className="ai-usage-saved-total"><span>Saved estimate</span><strong>{exactUsageUsd(round.estimatedCostUsd)}</strong></div>
      </>}
      {round.costSource === 'PLATFORM_REPORTED' && <p className="ai-usage-round-note">The round cost uses the amount reported by the provider.</p>}
      <details className="ai-usage-additional">
        <summary>Additional usage details <span title="Cache counts are reported usage details, not extra tokens to add to Input / Output. Costs shown are saved amounts, not recalculated with current prices." aria-label="About saved usage">ⓘ</span></summary>
        <dl className="ai-usage-detail-values">
          <div><dt>Cache read tokens</dt><dd>{round.cacheReadTokens ?? 'Not reported'}</dd></div>
          <div><dt>Cache write tokens</dt><dd>{round.cacheWriteTokens ?? 'Not reported'}</dd></div>
          {round.reportedCostUsd != null && <div><dt>Platform reported (USD)</dt><dd>{exactUsageUsd(round.reportedCostUsd)}</dd></div>}
          {!estimated && round.estimatedCostUsd != null && <div><dt>Saved estimate (USD)</dt><dd>{exactUsageUsd(round.estimatedCostUsd)}</dd></div>}
        </dl>
      </details>
    </div>
  </details>
}
