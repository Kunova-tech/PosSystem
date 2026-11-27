import { SearchField } from '@/components/ui/SearchField'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useCompanyStore } from '@/stores/companyStore'
import { ApiError } from '@/services/httpClient'
import { Button } from '@/components/ui/Button'
import { Popover } from '@/components/ui/Popover'
import { SidebarSelect } from '@/components/navigation/SidebarSelect'
import { ModelsPagination as SettingsPagination } from '../components/ModelsPagination'
import { useUsagePagination } from '../hooks/useUsagePagination'
import { TablePanel } from '@/components/ui/TablePanel'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { FlashToasts } from '@/components/ui/FlashToasts'
import { AiSettingsShell } from '../components/AiSettingsShell'
import { SettingsDrawer } from '../components/SettingsDrawer'
import { UsageRequestPanel, companyCostExplanation } from '../components/UsageRequestPanel'
import { UsageTrend, compactUsage, usageDate, usageMoney } from '../components/UsageTrend'
import { fetchBudgetStatus, fetchSecurityPolicy, type BudgetPeriodStatus, type SecurityPolicy } from '../services/securityService'
import { fetchTools } from '../services/toolsService'
import type { AiTool } from '../types/tools'
import { budgetUsage, fetchUsageRecords, usageBreakdown, usagePeriod, usageToday, usageTotals, type UsageGroup, type UsageMetric, type UsageRecord, type UsageRow } from '../services/usageService'
import { usageWindow, usageComparison, usageExportCsv, encodeUsageCsv, usageTokenLabel } from '../services/usagePresentation'
import { fetchUsageScopes, type UsageScope, fetchMyDailyUsage, fetchUsageBreakdown, fetchMyUsageSummary, type MyDailyUsage, type BreakdownRow, type MyUsageSummary } from '../services/usageService'
import '@/modules/ai/shared/AiConsole.css'
import './AiSettingsPage.css'
import './UsageCostPage.css'

const groups: UsageGroup[] = ['model', 'agent', 'user', 'tool', 'mcp']
const groupName = (group: UsageGroup) => group === 'mcp' ? 'MCP' : group[0].toUpperCase() + group.slice(1)
const costBasis = companyCostExplanation + ' Each round uses platform-reported cost first, otherwise a configured-price estimate.'
export function UsageCostPage() {
  const companyId = useCompanyStore(s => s.companyId)
  return import.meta.env.VITE_AI_BACKEND_MODE?.trim() === 'main'
    ? <LiveUsageWorkspace key={companyId} companyId={companyId} />
    : <UsageWorkspace key={companyId} companyId={companyId} />
}

function LiveUsageWorkspace({ companyId }: { companyId: string }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const requested = searchParams.get('period')
  const period = requested === '7' || requested === '60' ? requested : '30'
  const { start, end } = usageWindow(Number(period), usageToday('UTC'))
  const [access, setAccess] = useState<'checking' | 'allowed' | 'denied' | 'unavailable'>('checking')
  const scope = 'company'
  const [exportSlot, setExportSlot] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!companyId.trim()) return
    const request = new AbortController()
    void fetchUsageScopes(companyId, request.signal)
      .then(result => { if (!request.signal.aborted) setAccess(result.canViewCompany === true ? 'allowed' : 'denied') })
      .catch((error: unknown) => {
        if (!request.signal.aborted) {
          setAccess(error instanceof ApiError && error.status === 403 ? 'denied' : 'unavailable')
        }
      })
    return () => request.abort()
  }, [companyId])

  return <AiSettingsShell><div className="ai-usage-page">
    <div className="ai-usage-toolbar">
      <div className="ai-usage-period">
        <SidebarSelect menuPortal id="usage-period" label="Time range" hideLabel
          options={[{ value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: '60', label: 'Last 60 days' }]}
          value={period} onChange={value => setSearchParams(previous => {
            const next = new URLSearchParams(previous)
            next.set('period', value)
            return next
          }, { replace: true })} />
        <span className="ai-usage-period-date">{`${start} – ${end} · UTC`}</span>
      </div>
      <div className="ai-usage-export" ref={setExportSlot}>
        {access !== 'allowed' && <Button variant="secondary" disabled>Export</Button>}
      </div>
    </div>
    {companyId.trim() && access === 'allowed' ? <div className="ai-usage-scroll ai-usage-scroll--live">
      <MyUsagePanel key={`summary-${scope}`} scope={scope} companyId={companyId} start={start} end={end} />
      <div className="ai-usage-middle">
        <LiveUsageTrend key={scope} scope={scope} companyId={companyId} start={start} end={end} />
        <CompanyBudgetHealth companyId={companyId} />
      </div>
      <LiveUsageBreakdown key={`breakdown-${scope}`} scope={scope} companyId={companyId} start={start} end={end} exportSlot={exportSlot} />
    </div> : <p className="ai-usage-live-status" role="status">
      {!companyId.trim() ? 'Select a company to view its usage.'
        : access === 'denied' ? 'You do not have permission to view usage for this company.'
          : access === 'unavailable' ? 'Unable to check company usage permissions.'
            : 'Checking company usage permissions…'}
    </p>}
  </div></AiSettingsShell>
}

const summaryUsd = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', maximumFractionDigits: 6,
})

function recordedUsd(cost: number) {
  return cost > 0 && cost < 0.000001 ? '<$0.000001' : summaryUsd.format(cost)
}

const emptyDays: MyDailyUsage[] = []

function LiveUsageBreakdown({ companyId, start, end, scope, exportSlot }: {
  companyId: string; start: string; end: string; scope: UsageScope; exportSlot: HTMLDivElement | null
}) {
  const [view, setView] = useState<'summary' | 'requests'>('summary')
  const viewSwitch = <SidebarSelect menuPortal label="Usage view" hideLabel
    options={[{ value: 'summary', label: 'Grouped' }, { value: 'requests', label: 'Requests' }]}
    value={view} onChange={value => setView(value === 'requests' ? 'requests' : 'summary')} />
  return <>
    <div className="ai-usage-retained-view" hidden={view !== 'summary'}>
      <LiveUsageSummary companyId={companyId} start={start} end={end} scope={scope} exportSlot={exportSlot} viewSwitch={viewSwitch} active={view === 'summary'} />
    </div>
    <div className="ai-usage-retained-view" hidden={view !== 'requests'}>
      <UsageRequestPanel companyId={companyId} start={start} end={end} exportSlot={exportSlot} viewSwitch={viewSwitch} active={view === 'requests'} />
    </div>
  </>
}

function LiveUsageSummary({ companyId, start, end, scope, exportSlot, viewSwitch, active = true }: {
  companyId: string; start: string; end: string; scope: UsageScope; exportSlot: HTMLDivElement | null; viewSwitch: ReactNode; active?: boolean
}) {
  const companyName = useCompanyStore(state => state.companies.find(company => company.value === companyId)?.label ?? 'Company name unavailable')
  const [group, setGroup] = useState<UsageGroup>('model')
  const execution = group === 'tool' || group === 'mcp'
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<{ range: string; rows: BreakdownRow[] | null } | null>(null)
  const range = JSON.stringify([companyId, start, end, group])
  const ready = Boolean(companyId.trim())

  useEffect(() => {
    if (!ready || !active) return
    const request = new AbortController()
    void fetchUsageBreakdown(group, companyId, start, end, request.signal, scope)
      .then(rows => { if (!request.signal.aborted) setResult({ range, rows }) })
      .catch(() => { if (!request.signal.aborted) setResult({ range, rows: null }) })
    return () => request.abort()
  }, [ready, active, companyId, scope, start, end, range, group])

  const current = ready && result?.range === range ? result : null
  const loading = ready && !current
  const needle = query.trim().toLowerCase()
  const filtered = (current?.rows ?? []).filter(row =>
    [row.itemName ?? `${groupName(group)} name unavailable`, row.parentName ?? ''].some(value => value.toLowerCase().includes(needle)),
  )
  const { tableRef, rows, pagination } = useUsagePagination(filtered, loading, JSON.stringify([range, needle]))
  const emptyMessage = !ready ? 'Select a company to view your usage.'
    : loading ? `Loading ${group} usage…`
      : current?.rows === null ? `Unable to load ${group} usage.`
        : needle ? 'No matching usage.' : 'No usage recorded for this period.'

  function errorBase(row: BreakdownRow) {
    return row.executionCount ?? row.completedRequestCount ?? 0
  }

  function exportRows() {
    const headings = ['Company', 'From (UTC)', 'To (UTC)', groupName(group),
      ...(group === 'model' ? ['Provider'] : group === 'mcp' ? ['MCP server'] : []), 'Requests',
      ...(execution ? ['Executions'] : ['Input tokens', 'Output tokens', 'Known cost (USD)', 'Requests with unknown cost', 'Completed requests']),
      'Errors', 'Error rate (%)', ...(!execution ? ['Cost basis'] : [])]
    const values = filtered.map(row => [
      companyName, start, end, row.itemName ?? `${groupName(group)} name unavailable`, ...(['model', 'mcp'].includes(group) ? [row.parentName ?? 'Name unavailable'] : []),
      row.requestCount, ...(execution ? [row.executionCount] : [row.inputTokens, row.outputTokens,
      row.knownCostUsd, row.unknownCostRequestCount, row.completedRequestCount]),
      row.errorCount, errorBase(row) ? (100 * row.errorCount / errorBase(row)).toFixed(2) : null,
      ...(!execution ? [costBasis] : []),
    ])
    const csv = encodeUsageCsv([headings, ...values])
    const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `usage-${group}-${start}-${end}.csv`
    document.body.appendChild(link)
    try {
      link.click()
    } finally {
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
  }

  return <TablePanel className={`ai-usage-breakdown${pagination.pageSize === 0 ? ' is-auto-pagination' : ''}`}>
    <header className="ai-usage-breakdown-heading ai-usage-inspection-heading">
      <div className="ai-usage-view-title"><h3>Usage</h3>{viewSwitch}</div>
      <div className="ai-usage-header-search"><SearchField placeholder="Search breakdown…" aria-label="Search breakdown"
        value={query} onChange={event => setQuery(event.target.value)} /></div>
      {active && exportSlot && createPortal(<Button variant="secondary" disabled={!filtered.length} onClick={exportRows}>Export</Button>, exportSlot)}
    </header>
    {null}
    <TableToolbar className="ai-usage-group-toolbar" search={null}
      filters={<div className="ai-usage-segments" aria-label="Usage breakdown">
        {groups.map(value => <Button key={value} variant="ghost"
          aria-pressed={group === value} onClick={() => { setGroup(value); setQuery('') }}>By {groupName(value)}</Button>)}
      </div>} />
    <div className="console-table-wrap" ref={tableRef} tabIndex={0} aria-label="Scrollable usage breakdown">
      <table className="console-table ai-usage-table">
        <thead><tr><th>{groupName(group)}</th><th>Requests</th>{execution ? <th>Executions</th> : <><th>Tokens</th><th title={costBasis}>Known cost (USD)</th></>}<th>Error rate</th></tr></thead>
        <tbody>
          {rows.map(row => <tr key={JSON.stringify([row.parentId, row.itemId])}>
            <td><span className="ai-usage-identifier" title={row.itemName ?? undefined}>{row.itemName ?? `${groupName(group)} name unavailable`}</span></td>
            <td>{row.requestCount.toLocaleString()}</td>
            {execution ? <td>{row.executionCount}</td> : <><td>In {row.inputTokens?.toLocaleString() ?? '—'} · Out {row.outputTokens?.toLocaleString() ?? '—'}</td>
              <td>{row.knownCostUsd == null ? '—' : recordedUsd(row.knownCostUsd)}
                {(row.unknownCostRequestCount ?? 0) > 0 && <small className="ai-usage-tool-id">
                  {row.unknownCostRequestCount} with unknown cost</small>}</td></>}
            <td>{errorBase(row) > 0
              ? `${(row.errorCount / errorBase(row) * 100).toFixed(1)}%` : '—'}</td>
          </tr>)}
          {rows.length === 0 && <tr><td colSpan={execution ? 4 : 5}>{emptyMessage}</td></tr>}
        </tbody>
      </table>
    </div>
    <SettingsPagination id="live-model-usage-pagination" pagesLabel="Usage breakdown pages" {...pagination} />
  </TablePanel>
}

function LiveUsageTrend({ companyId, start, end, scope }: { companyId: string; start: string; end: string; scope: UsageScope }) {
  const [loaded, setLoaded] = useState<{ start: string; end: string; days: MyDailyUsage[] } | null>(null)
  const [failedRange, setFailedRange] = useState<string | null>(null)
  const [metric, setMetric] = useState<UsageMetric>('requests')
  const range = `${start}:${end}`

  useEffect(() => {
    if (!companyId.trim()) return
    const request = new AbortController()
    setFailedRange(null)
    void fetchMyDailyUsage(companyId, start, end, request.signal, scope)
      .then(days => { if (!request.signal.aborted) setLoaded({ start, end, days }) })
      .catch(() => { if (!request.signal.aborted) setFailedRange(range) })
    return () => request.abort()
  }, [companyId, scope, start, end, range])

  const failed = failedRange === range
  const current = loaded?.start === start && loaded?.end === end
  const shown = failed ? null : loaded
  const status = !companyId.trim() ? 'Select a company to view your usage trend.'
    : failed ? 'Unable to load daily usage.'
      : current ? undefined : shown ? 'Updating trend…' : 'Loading daily usage…'
  return <UsageTrend daily={shown?.days ?? emptyDays} start={shown?.start ?? start}
    end={shown?.end ?? end} metric={metric} onMetric={setMetric} status={status} failed={failed}
    compareControl={companyId.trim() && current && !failed ? <Popover
      label="Compare with previous period" trigger="Compare period">
      <UsageTrendComparison scope={scope} companyId={companyId} start={start} end={end} metric={metric} />
    </Popover> : undefined} />
}

function UsageTrendComparison({ companyId, start, end, metric, scope }: {
  companyId: string; start: string; end: string; metric: UsageMetric; scope: UsageScope
}) {
  const range = `${start}:${end}`
  const dayMs = 86_400_000
  const previous = usageWindow(
    (Date.parse(end) - Date.parse(start)) / dayMs + 1,
    new Date(Date.parse(start) - dayMs).toISOString().slice(0, 10),
  )
  const { start: previousStart, end: previousEnd } = previous
  const [result, setResult] = useState<{
    range: string; summaries: [MyUsageSummary, MyUsageSummary] | null
  } | null>(null)

  useEffect(() => {
    const request = new AbortController()
    void Promise.all([
      fetchMyUsageSummary(companyId, start, end, request.signal, scope),
      fetchMyUsageSummary(companyId, previousStart, previousEnd, request.signal, scope),
    ]).then(summaries => {
      if (!request.signal.aborted) setResult({ range, summaries })
    }).catch(() => {
      if (!request.signal.aborted) setResult({ range, summaries: null })
    })
    return () => request.abort()
  }, [companyId, scope, start, end, previousStart, previousEnd, range])

  const comparison = result?.range === range ? result : null
  const summaries = comparison?.summaries
  const formatCount = (value: number) => value.toLocaleString()
  const pair = (key: keyof MyUsageSummary, format = formatCount) => summaries?.map(summary => {
    const value = summary[key] ?? (summary.requestCount === 0 ? 0 : null)
    return value == null ? '—' : format(value)
  }).join(' vs ')
  const difference = summaries ? summaries[0].requestCount - summaries[1].requestCount : 0
  return <div className="ai-usage-trend-comparison" role="status">
    <span>Previous {usageDate(previousStart)} – {usageDate(previousEnd)} · UTC</span>
    {!comparison ? <span>Loading comparison…</span>
      : !summaries ? <span>Unable to load comparison.</span>
        : metric === 'tokens' ? <span>Input {pair('inputTokens')} · Output {pair('outputTokens')}</span>
          : metric === 'cost' ? <span>
            Known cost {pair('knownCostUsd', recordedUsd)}
            {summaries.some(summary => summary.unknownCostRequestCount > 0) && <>
              {' · Cost data is incomplete.'}
            </>}
          </span> : <span>Requests {pair('requestCount')} · {difference > 0 ? '+' : ''}{formatCount(difference)}</span>}
  </div>
}

function CompanyBudgetHealth({ companyId }: { companyId: string }) {
  const navigate = useNavigate()
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [monthly, setMonthly] = useState<BudgetPeriodStatus | null>(null)
  const [failed, setFailed] = useState(false)
  const [behavior, setBehavior] = useState<'warn' | 'block'>('warn')
  const [enforcementEnabled, setEnforcementEnabled] = useState(false)

  useEffect(() => {
    if (!companyId.trim()) return
    const request = new AbortController()
    void fetchBudgetStatus(companyId, request.signal)
      .then(status => {
        if (request.signal.aborted) return
        setMonthly(status.monthly)
        setBehavior(status.behavior ?? 'warn')
        setEnforcementEnabled(status.enforcementEnabled === true)
      })
      .catch(() => { if (!request.signal.aborted) setFailed(true) })
    return () => request.abort()
  }, [companyId])

  const limit = monthly?.limitUsd
  const cost = monthly?.knownCostUsd
  const used = cost != null && limit != null && limit > 0 ? cost / limit * 100 : null
  const percent = used == null ? null : Math.min(100, used)

  return <><section className="ai-usage-panel ai-usage-budget-panel">
    <header><h3>Budget Health</h3>
      <Button variant="ghost" disabled={!monthly} onClick={() => setDetailsOpen(true)}>View details</Button>
    </header>
    <div className="ai-usage-budget">
      <small>Company · Month to date (UTC)</small>
      {!companyId.trim() ? <p>Select a company to view budget status.</p>
        : failed ? <p role="alert">Company budget status is unavailable.</p>
          : !monthly ? <p role="status">Loading budget status…</p>
            : <>
              <dl>
                <div><dt>Monthly budget</dt><dd>{monthly.limitUsd == null ? 'Not configured' : recordedUsd(monthly.limitUsd)}</dd></div>
                <div><dt title={costBasis}>Known cost subtotal</dt><dd>{monthly.requestCount === 0 ? 'No usage'
                  : monthly.knownCostUsd == null ? 'Unknown' : recordedUsd(monthly.knownCostUsd)}</dd></div>
              </dl>
              {percent != null && <div className="ai-usage-progress" role="progressbar"
                aria-label="Monthly budget used by recorded costs" aria-valuemin={0} aria-valuemax={100}
                aria-valuenow={percent}><div style={{ width: `${percent}%` }} /></div>}
              {monthly.state === 'LIMIT_REACHED' && (
                <p className="ai-usage-budget-warning">
                  {behavior === 'block' && enforcementEnabled
                    ? 'Monthly budget reached · New calls are blocked'
                    : 'Warn · Monthly budget reached'}
                </p>
              )}
              {monthly.unknownCostRequestCount > 0 && <small>
                Cost data is incomplete · {monthly.unknownCostRequestCount.toLocaleString()} with unknown cost
              </small>}
            </>}
    </div>
  </section>
    <SettingsDrawer open={detailsOpen} title="Budget Health" description="Company · Month to date (UTC)"
      closeLabel="Close budget details" onClose={() => setDetailsOpen(false)}
      footer={<Button variant="secondary" onClick={() => navigate('/ai/ai/ai-settings/security-limits')}>Manage budget</Button>}>
      {monthly && <UsageDetails rows={[
        ['Monthly budget', limit == null ? 'Not configured' : recordedUsd(limit)],
        ['Known cost subtotal', cost == null ? (monthly.requestCount === 0 ? 'No usage' : 'Unknown') : recordedUsd(cost)],
        ['Requests with unknown cost', monthly.unknownCostRequestCount.toLocaleString()],
        ['When budget is reached',
          behavior === 'block' ? 'Block new calls' : 'Warn only'],
        ['Budget enforcement',
          enforcementEnabled ? 'Enabled' : 'Disabled'],
      ]} />}
      {monthly && behavior === 'block' && !enforcementEnabled && (
        <p className="ai-usage-disclaimer">
          Block is configured, but enforcement is disabled on this server.
          Calls are not blocked by this setting.
        </p>
      )}
    </SettingsDrawer>
  </>
}

function MyUsagePanel({ companyId, start, end, scope }: { companyId: string; start: string; end: string; scope: UsageScope }) {
  const [loaded, setLoaded] = useState<{ range: string; summary: MyUsageSummary } | null>(null)
  const [failedRange, setFailedRange] = useState<string | null>(null)
  const range = `${start}:${end}`
  useEffect(() => {
    if (!companyId.trim()) return
    const request = new AbortController()
    setFailedRange(null)
    void fetchMyUsageSummary(companyId, start, end, request.signal, scope)
      .then(summary => { if (!request.signal.aborted) setLoaded({ range, summary }) })
      .catch(() => { if (!request.signal.aborted) setFailedRange(range) })
    return () => request.abort()
  }, [companyId, scope, start, end, range])

  const failed = failedRange === range
  const summary = failed ? null : loaded?.summary
  const current = loaded?.range === range
  const cost = summary?.knownCostUsd
  return <section className="ai-usage-live-summary" aria-label={scope === 'company' ? 'Company usage' : 'My usage'}>
    {companyId.trim() && <>
      <div className="ai-usage-kpis">
        <dl><dt>Requests</dt><dd>{summary?.requestCount.toLocaleString() ?? '—'}</dd></dl>
        <dl className="ai-usage-token-pair">
          <div><dt title="Input tokens"><span className="ai-usage-label-full">Input tokens</span><span className="ai-usage-label-compact">Input</span></dt><dd tabIndex={0} title={`Input: ${summary?.inputTokens?.toLocaleString('en-US') ?? 'Unknown'} tokens`} aria-label={`Input: ${summary?.inputTokens?.toLocaleString('en-US') ?? 'Unknown'} tokens`}>{usageTokenLabel(summary?.inputTokens)}</dd></div>
          <div><dt title="Output tokens"><span className="ai-usage-label-full">Output tokens</span><span className="ai-usage-label-compact">Output</span></dt><dd tabIndex={0} title={`Output: ${summary?.outputTokens?.toLocaleString('en-US') ?? 'Unknown'} tokens`} aria-label={`Output: ${summary?.outputTokens?.toLocaleString('en-US') ?? 'Unknown'} tokens`}>{usageTokenLabel(summary?.outputTokens)}</dd></div>
        </dl>
        <dl><dt title="Requests with unknown cost"><span className="ai-usage-label-full">Requests with unknown cost</span><span className="ai-usage-label-compact">Unknown cost requests</span></dt><dd>{summary?.unknownCostRequestCount.toLocaleString() ?? '—'}</dd></dl>
        <dl>
          <dt title={costBasis}>Known cost subtotal (USD)</dt>
          <dd>
            {!summary
              ? '—'
              : summary.requestCount === 0
                ? 'No usage'
                : cost == null
                  ? 'Unknown'
                  : recordedUsd(cost)}
          </dd>
        </dl>
      </div>
    </>}
    <p className="ai-usage-live-status" role={failed ? 'alert' : 'status'}>
      {!companyId.trim() ? 'Select a company to view your usage.'
        : failed ? 'Unable to load your usage.'
          : !current ? (summary && loaded
            ? `Updating your usage… Showing ${loaded.range.replace(':', ' – ')} · UTC.`
            : 'Loading your usage…')
            : summary?.requestCount === 0
              ? 'No usage recorded for this period.'
              : summary && summary.unknownCostRequestCount > 0
                ? `Cost data is incomplete · ${summary.unknownCostRequestCount.toLocaleString()} requests have unknown or incomplete cost. The known subtotal is not the full cost.`
                : null}
    </p>
  </section>
}

function UsageWorkspace({ companyId }: { companyId: string }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedPeriod = searchParams.get('period') ?? '30'
  const initialPeriod = ['7', '30', '60'].includes(requestedPeriod) ? requestedPeriod : '30'
  const navigate = useNavigate(), [records, setRecords] = useState<UsageRecord[]>([]), [tools, setTools] = useState<AiTool[]>([]), [policy, setPolicy] = useState<SecurityPolicy | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState<string | null>(null), [attempt, setAttempt] = useState(0)
  const [period, setPeriod] = useState(initialPeriod), [compare, setCompare] = useState(false), [metric, setMetric] = useState<UsageMetric>('requests'), [group, setGroup] = useState<UsageGroup>('model'), [query, setQuery] = useState(''), [detail, setDetail] = useState<UsageRow | null>(null), [budgetOpen, setBudgetOpen] = useState(false), [message, setMessage] = useState<string | null>(null)
  useEffect(() => { let active = true; setLoading(true); setError(null); void Promise.all([fetchUsageRecords(companyId), fetchSecurityPolicy(companyId), fetchTools(companyId)]).then(([data, saved, currentTools]) => { if (active) { setRecords(data); setPolicy(saved.policy); setTools(currentTools) } }).catch(e => { if (active) setError(e instanceof Error ? e.message : 'Unable to load usage.') }).finally(() => { if (active) setLoading(false) }); return () => { active = false } }, [companyId, attempt])
  const today = usageToday(), range = usageWindow(Number(period), today), current = useMemo(() => usagePeriod(records, Number(period), false, today), [records, period, today]), previous = useMemo(() => usageTotals(usagePeriod(records, Number(period), true, today)), [records, period, today]), totals = useMemo(() => usageTotals(current), [current])
  const rows = useMemo(() => usageBreakdown(current, group, tools), [current, group, tools]), filtered = rows.filter(row => row.name.toLowerCase().includes(query.trim().toLowerCase())), budget = policy ? budgetUsage(records, policy.monthly, today) : null
  const { tableRef, rows: pageRows, pagination } = useUsagePagination(filtered, loading, JSON.stringify([period, group, query]))
  const metrics = [{ label: 'Requests', value: totals.requests, previous: previous.requests, format: (n: number) => Math.round(n).toLocaleString() }, { label: 'Tokens', value: totals.input + totals.output, previous: previous.input + previous.output, format: compactUsage }, { label: 'Agent Runs', value: totals.runs, previous: previous.runs, format: (n: number) => Math.round(n).toLocaleString() }, { label: 'Estimated Cost', value: totals.cost, previous: previous.cost, format: usageMoney }]
  function exportCsv() { const csv = usageExportCsv(filtered, group, useCompanyStore.getState().companies.find(company => company.value === companyId)?.label ?? 'Company name unavailable', range); const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' })), link = document.createElement('a'); link.href = url; link.download = `sample-usage-${group}-${range.start}-${range.end}.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); setMessage('Exported all matching rows for the selected period and breakdown. Costs are mock estimates in MYR.') }
  useEffect(() => { setPeriod(initialPeriod); setDetail(null) }, [initialPeriod])
  function changePeriod(value: string) { setPeriod(value); setDetail(null); setSearchParams(previous => { const next = new URLSearchParams(previous); next.set('period', value); return next }, { replace: true }) }
  return <AiSettingsShell><FlashToasts message={message} onClearMessage={() => setMessage(null)} /><div className="ai-usage-page"><div className="ai-usage-toolbar"><SidebarSelect menuPortal id="usage-period" label="Time range" hideLabel options={[{ value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: '60', label: 'Last 60 days' }]} value={period} onChange={changePeriod} /><label className="ai-usage-compare"><input type="checkbox" checked={compare} onChange={e => setCompare(e.target.checked)} />Compare previous period</label><Button variant="secondary" disabled={loading || !!error || !filtered.length} onClick={exportCsv}>Export</Button></div>
    <div className="ai-usage-scroll">
      {loading ? <p role="status">Loading usage and budget…</p> : error ? <div role="alert"><p>{error}</p><Button variant="secondary" onClick={() => setAttempt(v => v + 1)}>Retry</Button></div> : <>
        <div className="ai-usage-kpis">{metrics.map(item => <dl key={item.label}><dt>{item.label}</dt><dd>{item.format(item.value)}</dd><small hidden={!compare}>{compare ? usageComparison(item.value, item.previous, Number(period)) : `Selected ${period} days`}</small></dl>)}</div>

        <div className="ai-usage-middle"><UsageTrend records={current} metric={metric} onMetric={setMetric} />
          <section className={'ai-usage-panel ai-usage-budget-panel ' + (budget && policy ? (budget.spent >= policy.monthly ? 'is-over-budget' : budget.forecast > policy.monthly ? 'is-budget-warning' : 'is-within-budget') : '')}><header><h3>Budget Health</h3><Button variant="ghost" onClick={() => setBudgetOpen(true)}>View details</Button></header>{policy && budget ? <div className="ai-usage-budget"><small>{new Date(today + 'T00:00:00Z').toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })} · Month to date · independent of time filter</small><dl><div><dt>Monthly budget</dt><dd>{usageMoney(policy.monthly)}</dd></div><div><dt>Spent (estimated)</dt><dd>{usageMoney(budget.spent)}</dd></div><div><dt>{budget.remaining >= 0 ? 'Remaining' : 'Over budget'}</dt><dd>{usageMoney(Math.abs(budget.remaining))}</dd></div></dl><div className="ai-usage-progress" role="progressbar" aria-label="Monthly budget used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, budget.used))} aria-valuetext={`${budget.used.toFixed(1)}% used`}><div style={{ width: `${Math.min(100, Math.max(0, budget.used))}%` }} /></div><small>{budget.used.toLocaleString('en-MY', { maximumFractionDigits: budget.used >= 100 ? 0 : 1 })}% used</small><div className="ai-usage-budget-state"><div><strong>{budget.remaining < 0 ? 'Over budget · ' + usageMoney(Math.abs(budget.remaining)) : budget.spent === policy.monthly ? 'Budget reached' : budget.forecast > policy.monthly ? 'Forecast over budget' : 'Within budget'}</strong><small>{policy.behavior === 'warn' ? 'Warn user at limit' : 'Block new requests at limit'}</small></div><div><small>Month-end forecast</small><strong>{usageMoney(budget.forecast)}</strong></div></div></div> : null}</section></div>
        <TablePanel className={'ai-usage-breakdown' + (pagination.pageSize === 0 ? ' is-auto-pagination' : '')}><header className="ai-usage-breakdown-heading"><h3>Usage Breakdown</h3><small>{`${usageDate(range.start)} – ${usageDate(range.end)}`}</small></header><TableToolbar search={<><SearchField containerClassName="ai-usage-search-wide" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search breakdown…" aria-label="Search breakdown" /><SearchField containerClassName="ai-usage-search-compact" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search…" aria-label="Search breakdown" /></>} filters={<div className="ai-usage-segments" aria-label="Usage breakdown">{groups.map(value => <Button key={value} variant="ghost" aria-pressed={group === value} onClick={() => { setGroup(value); setQuery(''); setDetail(null) }}>By {groupName(value)}</Button>)}</div>} /><div className="console-table-wrap" ref={tableRef} tabIndex={0} aria-label="Scrollable usage breakdown"><table className="console-table ai-usage-table"><thead><tr><th>{groupName(group)}</th><th>Requests</th><th>Tokens</th><th>Est. cost (MYR)</th><th>Error rate</th></tr></thead><tbody>{pageRows.map(row => <tr key={row.id}><td><button type="button" className="ai-usage-row-link" onClick={() => setDetail(row)}>{row.name}</button></td><td>{row.requests.toLocaleString()}</td><td>{compactUsage(row.input + row.output)}</td><td>{row.cost.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td><td>{row.requests ? (row.errors / row.requests * 100).toFixed(2) + '%' : '—'}</td></tr>)}{!filtered.length ? <tr><td colSpan={5}>{query.trim() ? <>No usage matches this search. <Button variant="ghost" onClick={() => setQuery('')}>Clear search</Button></> : 'No usage recorded for this breakdown in the selected period.'}</td></tr> : null}</tbody></table></div><SettingsPagination id="usage-breakdown-pagination" pagesLabel="Usage breakdown pages" {...pagination} /></TablePanel>
      </>}
    </div></div>
    <SettingsDrawer open={!!detail} title={detail?.name ?? 'Usage details'} description={`Mock usage · ${range.start} to ${range.end} · estimated cost in MYR`} closeLabel="Close usage details" onClose={() => setDetail(null)}>{detail ? <UsageDetails rows={[['Requests', detail.requests.toLocaleString()], ['Input tokens', detail.input.toLocaleString()], ['Output tokens', detail.output.toLocaleString()], ['Agent runs', detail.runs.toLocaleString()], ['Tool calls', detail.calls.toLocaleString()], ['Estimated cost', usageMoney(detail.cost)], ['Errors', detail.errors.toLocaleString()]]} /> : null}</SettingsDrawer>
    <SettingsDrawer open={budgetOpen} title="Budget Health" description="Saved Security & Limits budget · current month" closeLabel="Close budget details" onClose={() => setBudgetOpen(false)} footer={<Button variant="secondary" onClick={() => navigate('/ai/ai/ai-settings/security-limits')}>Manage budget</Button>}>{policy && budget ? <><UsageDetails rows={[['Monthly budget', usageMoney(policy.monthly)], ['Daily budget', usageMoney(policy.daily)], ['Spent (estimated)', usageMoney(budget.spent)], ['Remaining', usageMoney(budget.remaining)], ['Used', budget.used.toFixed(1) + '%'], ['Month-end forecast', usageMoney(budget.forecast)], ['When limit reached', policy.behavior === 'warn' ? 'Warn user' : 'Block new requests']]} /><p className="ai-usage-disclaimer">Forecast uses month-to-date daily average. Budget Health always uses the current month, independent of the usage filter. Costs are seeded mock estimates, independent of configured model pricing, and are not provider invoices. Usage is simulated; no billing or runtime enforcement is connected.</p></> : null}</SettingsDrawer>
  </AiSettingsShell>
}
function UsageDetails({ rows }: { rows: [string, string][] }) { return <dl className="ai-usage-detail-values">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl> }




