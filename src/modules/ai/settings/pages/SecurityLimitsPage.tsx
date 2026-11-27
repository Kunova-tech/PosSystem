import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { useCompanyStore } from '@/stores/companyStore'
import { useAuthStore } from '@/stores/authStore'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { FlashToasts } from '@/components/ui/FlashToasts'
import { FormField } from '@/components/ui/FormField'
import { Popover } from '@/components/ui/Popover'
import { TextField } from '@/components/ui/TextField'
import { SidebarSelect } from '@/components/navigation/SidebarSelect'
import { IconShieldCheck, IconSpark, IconSettings, IconTrash, IconShield, IconSend, IconPencil, IconInfo } from '@/components/icons/Icons'
import { AiSettingsShell } from '../components/AiSettingsShell'
import { SettingsDrawer } from '../components/SettingsDrawer'
import { fetchEffectiveChatLimits, fetchExecutionLimitsHistory, fetchSecurityPolicy, saveEffectiveChatLimits, saveSecurityPolicy, validateSecurityPolicy, SENSITIVE_ACTIONS, type EffectiveChatLimits, type PolicyChange, type SecurityPolicy, type SecuritySnapshot, type SensitiveAction } from '../services/securityService'
import {
  fetchExternalMessagePolicy,
  fetchExternalMessagePolicyHistory,
  saveExternalMessagePolicy,
  fetchBudgetLimits,
  saveBudgetLimits,
  fetchBudgetStatus,
  fetchBudgetLimitsHistory,
  type BudgetStatus,
  type BudgetLimits,
  type ExternalMessagePolicy,
} from '../services/securityService'
import '@/modules/ai/shared/AiConsole.css'
import './AiSettingsPage.css'
import './SecurityLimitsPage.css'

const actionIcons = { deleteData: IconTrash, financialData: IconPencil, permissions: IconShield, externalMessage: IconSend, accountChanges: IconSettings }

export function SecurityLimitsPage() {
  const companyId = useCompanyStore(s => s.companyId)
  return import.meta.env.VITE_AI_BACKEND_MODE?.trim() === 'main'
    ? <LiveSecurityWorkspace key={companyId} companyId={companyId} />
    : <SecurityWorkspace key={companyId} companyId={companyId} />
}

const budgetUsdFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 6,
})

function formatBudgetStatusUsd(value: number | null) {
  if (value === null) return '—'
  if (value > 0 && value < 0.000001) return '<$0.000001'
  return budgetUsdFormatter.format(value)
}

const executionFields = [
  { key: 'maxModelRounds', label: 'Max model rounds', min: 1, max: 2 },
  { key: 'maxToolCalls', label: 'Max tool calls', min: 0, max: 8 },
  { key: 'timeoutSeconds', label: 'Execution timeout', min: 1, max: 90 },
] as const

function LiveSecurityWorkspace({ companyId }: { companyId: string }) {
  const [limits, setLimits] = useState<EffectiveChatLimits | null>(null)
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [limitsDirty, setLimitsDirty] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const saveRequest = useRef<AbortController | null>(null)
  const [history, setHistory] =
    useState<Awaited<ReturnType<typeof fetchExecutionLimitsHistory>> | null>(null)
  const [historyError, setHistoryError] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyVersion, setHistoryVersion] = useState(0)
  const [externalPolicy, setExternalPolicy] = useState<ExternalMessagePolicy | null>(null)
  const [externalSaving, setExternalSaving] = useState(false)
  const [externalError, setExternalError] = useState<string | null>(null)
  const externalSaveRequest = useRef<AbortController | null>(null)
  const [externalHistory, setExternalHistory] =
    useState<Awaited<ReturnType<typeof fetchExternalMessagePolicyHistory>> | null>(null)
  const [externalHistoryFailed, setExternalHistoryFailed] = useState(false)
  const [externalHistoryVersion, setExternalHistoryVersion] = useState(0)

  useEffect(() => {
    if (!companyId.trim()) return

    const request = new AbortController()
    void fetchExternalMessagePolicy(companyId, request.signal)
      .then(policy => {
        if (!request.signal.aborted) setExternalPolicy(policy)
      })
      .catch(() => {
        if (!request.signal.aborted) {
          setExternalError('External message policy is unavailable.')
        }
      })

    return () => {
      request.abort()
      externalSaveRequest.current?.abort()
      externalSaveRequest.current = null
    }
  }, [companyId])

  async function changeExternalConfirmation(required: boolean) {
    if (!externalPolicy?.canEdit || externalSaveRequest.current ||
      required === externalPolicy.requireConfirmation) return

    const request = new AbortController()
    externalSaveRequest.current = request
    setExternalSaving(true)
    setExternalError(null)

    try {
      const policy = await saveExternalMessagePolicy(companyId, required, request.signal)
      if (!request.signal.aborted) {
        setExternalPolicy(policy)
        setExternalHistoryVersion(version => version + 1)
      }
    } catch (error) {
      if (request.signal.aborted) return

      if ((error as { status?: number } | null)?.status === 403) {
        setExternalPolicy(previous => previous ? { ...previous, canEdit: false } : previous)
        setExternalError('You no longer have permission to save this policy.')
      } else {
        setExternalError('Unable to save the external message policy.')
      }
    } finally {
      if (externalSaveRequest.current === request) {
        externalSaveRequest.current = null
        setExternalSaving(false)
      }
    }
  }

  useEffect(() => {
    if (!companyId.trim()) return
    const request = new AbortController()
    setHistoryError(false)
    void fetchExecutionLimitsHistory(companyId, request.signal)
      .then(result => { if (!request.signal.aborted) setHistory(result) })
      .catch(() => { if (!request.signal.aborted) setHistoryError(true) })
    return () => request.abort()
  }, [companyId, historyVersion])

  const historyItems: PolicyChange[] = (history?.items ?? []).map(item => ({
    id: item.id,
    actor: item.actorUserId,
    field: executionFields.find(field => field.key === item.field)?.label ?? item.field,
    before: String(item.before),
    after: String(item.after),
    time: item.time,
  }))

  useEffect(() => {
    if (!companyId.trim()) return
    const request = new AbortController()
    void fetchEffectiveChatLimits(companyId, request.signal).then(result => {
      if (!request.signal.aborted) setLimits(result)
    }).catch(() => {
      if (!request.signal.aborted) setFailed(true)
    })
    return () => {
      request.abort()
      saveRequest.current?.abort()
      saveRequest.current = null
    }
  }, [companyId])

  async function submitLimits(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!limits?.canEdit || saveRequest.current) return

    const data = new FormData(event.currentTarget)
    const values = { maxModelRounds: 0, maxToolCalls: 0, timeoutSeconds: 0 }
    setSaved(false)
    for (const field of executionFields) {
      const raw = data.get(field.key)
      const value = typeof raw === 'string' && raw.trim() ? Number(raw) : NaN
      if (!Number.isInteger(value) || value < field.min || value > field.max) {
        setSaveError(`${field.label} must be between ${field.min} and ${field.max}.`)
        return
      }
      values[field.key] = value
    }
    if (executionFields.every(({ key }) => values[key] === limits[key])) return

    const request = new AbortController()
    saveRequest.current = request
    setSaving(true)
    setSaveError(null)
    try {
      const result = await saveEffectiveChatLimits(companyId, values, request.signal)
      if (request.signal.aborted) return
      setLimits(result)
      setLimitsDirty(false)
      setSaved(true)
      setHistoryVersion(version => version + 1)
    } catch (error) {
      if (request.signal.aborted) return
      if ((error as { status?: number } | null)?.status === 403) {
        setLimits(previous => previous ? { ...previous, canEdit: false } : previous)
        setSaveError('You no longer have permission to save these limits.')
      } else {
        setSaveError('Unable to save execution limits.')
      }
    } finally {
      if (saveRequest.current === request) {
        saveRequest.current = null
        setSaving(false)
      }
    }
  }

  useEffect(() => {
    if (!companyId.trim()) return
    const request = new AbortController()
    setExternalHistoryFailed(false)
    void fetchExternalMessagePolicyHistory(companyId, request.signal)
      .then(result => { if (!request.signal.aborted) setExternalHistory(result) })
      .catch(() => {
        if (request.signal.aborted) return
        setExternalHistory(null)
        setExternalHistoryFailed(true)
      })
    return () => request.abort()
  }, [companyId, externalHistoryVersion])

  const [budget, setBudget] = useState<BudgetLimits | null>(null)
  const [budgetBehavior, setBudgetBehavior] =
    useState<'warn' | 'block'>('warn')

  useEffect(() => {
    setBudgetBehavior(budget?.behavior ?? 'warn')
  }, [budget])
  const [budgetSaving, setBudgetSaving] = useState(false)
  const [budgetSaved, setBudgetSaved] = useState(false)
  const [budgetDirty, setBudgetDirty] = useState(false)
  const [budgetError, setBudgetError] = useState<string | null>(null)
  const budgetSaveRequest = useRef<AbortController | null>(null)

  useEffect(() => {
    if (!companyId.trim()) return

    const request = new AbortController()
    void fetchBudgetLimits(companyId, request.signal)
      .then(result => {
        if (!request.signal.aborted) setBudget(result)
      })
      .catch(() => {
        if (!request.signal.aborted) setBudgetError('Budget settings are unavailable.')
      })

    return () => {
      request.abort()
      budgetSaveRequest.current?.abort()
      budgetSaveRequest.current = null
    }
  }, [companyId])

  const [budgetStatus, setBudgetStatus] = useState<BudgetStatus | null>(null)
  const [budgetStatusFailed, setBudgetStatusFailed] = useState(false)
  const [budgetStatusVersion, setBudgetStatusVersion] = useState(0)
  const budgetStatusRequest = useRef<AbortController | null>(null)

  useEffect(() => {
    if (!companyId.trim()) return

    const request = new AbortController()
    budgetStatusRequest.current = request
    void fetchBudgetStatus(companyId, request.signal)
      .then(result => {
        if (!request.signal.aborted) setBudgetStatus(result)
      })
      .catch(() => {
        if (!request.signal.aborted) setBudgetStatusFailed(true)
      })

    return () => request.abort()
  }, [companyId, budgetStatusVersion])

  const [budgetHistory, setBudgetHistory] =
    useState<Awaited<ReturnType<typeof fetchBudgetLimitsHistory>> | null>(null)
  const [budgetHistoryFailed, setBudgetHistoryFailed] = useState(false)

  useEffect(() => {
    if (!companyId.trim()) return
    const request = new AbortController()
    setBudgetHistoryFailed(false)
    void fetchBudgetLimitsHistory(companyId, request.signal)
      .then(result => { if (!request.signal.aborted) setBudgetHistory(result) })
      .catch(() => { if (!request.signal.aborted) setBudgetHistoryFailed(true) })
    return () => request.abort()
  }, [companyId, budgetStatusVersion])

  const budgetHistoryItems: PolicyChange[] =
    (budgetHistory?.items ?? []).map(item => {
      const modeLabel = (value: 'warn' | 'block') =>
        value === 'block' ? 'Block new calls' : 'Warn only'

      const changes: {
        label: string
        before: string
        after: string
      }[] = []

      if (item.beforeDailyUsd !== item.afterDailyUsd) {
        changes.push({
          label: 'Daily budget',
          before: formatBudgetStatusUsd(item.beforeDailyUsd),
          after: formatBudgetStatusUsd(item.afterDailyUsd),
        })
      }

      if (item.beforeMonthlyUsd !== item.afterMonthlyUsd) {
        changes.push({
          label: 'Monthly budget',
          before: formatBudgetStatusUsd(item.beforeMonthlyUsd),
          after: formatBudgetStatusUsd(item.afterMonthlyUsd),
        })
      }

      const beforeMode = item.beforeBehavior ?? 'warn'
      const afterMode = item.afterBehavior ?? 'warn'

      if (beforeMode !== afterMode) {
        changes.push({
          label: 'Budget action',
          before: modeLabel(beforeMode),
          after: modeLabel(afterMode),
        })
      }

      const describe = (side: 'before' | 'after') =>
        changes.map(change =>
          changes.length > 1
            ? `${change.label} ${change[side]}`
            : change[side]
        ).join(' · ')

      return {
        id: `budget-${item.id}`,
        actor: item.actorUserId,
        field: changes.length === 1
          ? changes[0].label
          : 'Budget limits',
        before: item.beforeDailyUsd === null
          ? 'Not configured'
          : describe('before'),
        after: describe('after'),
        time: item.time,
      }
    })

  const externalHistoryItems: PolicyChange[] = (externalHistory?.items ?? []).map(item => ({
    id: `external-message-${item.id}`,
    field: 'Send External Message',
    before: item.before ? 'On' : 'Off',
    after: item.after ? 'On' : 'Off',
    time: item.time,
    actor: item.actorUserId,
  }))

  const recentPolicyItems = [...historyItems, ...budgetHistoryItems, ...externalHistoryItems]
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
    .slice(0, 50)
  const policyHistoryLoading =
    (!history && !historyError) || (!budgetHistory && !budgetHistoryFailed)
    || (!externalHistory && !externalHistoryFailed)
  const hasPolicyHistory = history?.available || budgetHistory?.available || externalHistory?.available

  async function submitBudget(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!budget?.canEdit || budgetSaveRequest.current) return

    setBudgetSaved(false)
    const data = new FormData(event.currentTarget)
    const daily = String(data.get('dailyUsd') ?? '').trim()
    const monthly = String(data.get('monthlyUsd') ?? '').trim()
    const usd = /^\d{1,10}(?:\.\d{1,2})?$/
    const dailyUsd = Number(daily)
    const monthlyUsd = Number(monthly)

    if (!usd.test(daily) || !usd.test(monthly) || dailyUsd <= 0 || monthlyUsd <= 0) {
      setBudgetError('Enter positive USD amounts with up to two decimal places.')
      return
    }
    if (monthlyUsd < dailyUsd) {
      setBudgetError('Monthly budget must be at least the daily budget.')
      return
    }
    if (
      dailyUsd === budget.dailyUsd &&
      monthlyUsd === budget.monthlyUsd &&
      budgetBehavior === budget.behavior
    ) return

    const request = new AbortController()
    budgetSaveRequest.current = request
    setBudgetSaving(true)
    setBudgetError(null)
    try {
      const result = await saveBudgetLimits(
        companyId,
        { dailyUsd, monthlyUsd, behavior: budgetBehavior },
        request.signal,
      )
      if (request.signal.aborted) return
      setBudget(result)
      setBudgetDirty(false)
      setBudgetSaved(true)
      budgetStatusRequest.current?.abort()
      setBudgetStatus(null)
      setBudgetStatusFailed(false)
      setBudgetStatusVersion(version => version + 1)
    } catch (error) {
      if (request.signal.aborted) return
      if ((error as { status?: number } | null)?.status === 403) {
        setBudget(previous => previous ? { ...previous, canEdit: false } : previous)
        setBudgetError('You no longer have permission to save the budget.')
      } else {
        setBudgetError('Unable to save the budget.')
      }
    } finally {
      if (budgetSaveRequest.current === request) {
        budgetSaveRequest.current = null
        setBudgetSaving(false)
      }
    }
  }

  const budgetFields = [
    { key: 'dailyUsd', label: 'Daily budget', period: 'daily' },
    { key: 'monthlyUsd', label: 'Monthly budget', period: 'monthly' },
  ] as const

  const fields = [
    ['Max model rounds', limits?.maxModelRounds ?? '—'],
    ['Max tool calls', limits?.maxToolCalls ?? '—'],
    ['Execution timeout', limits ? <>{limits.timeoutSeconds} seconds</> : '—'],
    ['Max file upload', '—'],
  ] as const

  return (
    <AiSettingsShell>
      <div className="ai-security-page ai-security-page--live">
        <section className="ai-security-frame">
          <dl className="ai-security-summary">
            <div><dt>Security posture</dt><dd>—</dd><small>Company policy unavailable</small></div>
            <div><dt>Runtime policy</dt><dd>{limits ? 'Active' : '—'}</dd><small>See Execution Limits</small></div>
            <div>
              <dt>Monthly budget</dt>
              <dd>{formatBudgetStatusUsd(budget?.monthlyUsd ?? null)}</dd>
              <small>{budget?.monthlyUsd != null ? 'Saved company limit'
                : budget ? 'No budget configured'
                  : budgetError ? 'Company budget unavailable'
                    : companyId.trim() ? 'Loading budget…' : 'Select a company'}</small>
            </div>
          </dl>
          <div className="ai-security-scroll">
            <div className="ai-security-grid">
              <div className="ai-security-column ai-security-column--left">
              <section className="ai-security-card ai-security-sensitive">
                <header><IconShieldCheck /><div><h3>Sensitive Actions</h3><p>— means no AI tool is available for this action.</p></div></header>
                <div className="ai-security-card-body">
                  {SENSITIVE_ACTIONS.map(action => {
                    const ActionIcon = actionIcons[action.id]
                    if (action.id === 'externalMessage') {
                      return <label className={'ai-security-action' +
                        (externalPolicy?.canEdit ? '' : ' ai-security-action--readonly')} key={action.id}>
                        <span className="ai-security-action-icon" aria-hidden="true"><ActionIcon /></span>
                        <span className="ai-security-action-copy">
                          <strong>{action.label}</strong>
                          <small>Extra confirmation for reviewed MCP tools that send messages.</small>
                          {externalSaving && <small role="status">Saving…</small>}
                          {externalError && <small role="alert">{externalError}</small>}
                        </span>
                        {externalPolicy ? <input type="checkbox" role="switch"
                          aria-label="Require company confirmation for Send External Message"
                          checked={externalPolicy.requireConfirmation}
                          disabled={!externalPolicy.canEdit || externalSaving}
                          onChange={event => { void changeExternalConfirmation(event.currentTarget.checked) }} />
                          : <span aria-label="Unavailable">—</span>}
                      </label>
                    }
                    return <div className="ai-security-action ai-security-action--readonly" key={action.id}>
                      <span className="ai-security-action-icon" aria-hidden="true"><ActionIcon /></span>
                      <span className="ai-security-action-copy"><strong>{action.label}</strong><small>{action.description}</small></span>
                      <span aria-label="No AI tool available">—</span>
                    </div>
                  })}
                </div>
              </section>
              <section className="ai-security-card ai-security-changes ai-security-changes--live">
                <header>
                  <h3>Recent Policy Changes</h3>
                  {recentPolicyItems.length > 0 &&
                    <Button variant="secondary" onClick={() => setHistoryOpen(true)}>View history</Button>}
                </header>
                <div className="ai-security-card-body">
                  {!companyId.trim() ? <p>Select a company to view policy history.</p>
                    : recentPolicyItems.length > 0 ? <PolicyHistory items={recentPolicyItems.slice(0, 4)} showActor={false}
                      compact onOpen={() => setHistoryOpen(true)} />
                      : policyHistoryLoading ? <p role="status">Loading policy history…</p>
                        : hasPolicyHistory ? <PolicyHistory items={[]} />
                          : <p className="ai-security-empty">Policy history is unavailable.</p>}
                </div>
              </section>
              </div>
              <div className="ai-security-column ai-security-column--right">
              <section className="ai-security-card ai-security-execution">
                <header className="ai-security-card-heading">
                  <IconSpark /><div><h3>Execution Limits</h3><p>Applies to new tool chat requests.</p></div>
                  {limits?.canEdit && <Button form="live-execution-limits-form" type="submit"
                    aria-label="Save execution limits" disabled={saving || !limitsDirty}>
                    {saving ? 'Saving…' : 'Save'}
                  </Button>}
                </header>
                {limits?.canEdit ? (
                  <form
                    key={`${limits.maxModelRounds}:${limits.maxToolCalls}:${limits.timeoutSeconds}`}
                    id="live-execution-limits-form"
                    className="ai-security-card-body ai-security-fields"
                    onSubmit={submitLimits}
                    onChange={event => {
                      const data = new FormData(event.currentTarget)
                      setLimitsDirty(executionFields.some(({ key }) => {
                        const value = String(data.get(key) ?? '').trim()
                        return value === '' || Number(value) !== limits[key]
                      }))
                      setSaved(false)
                      setSaveError(null)
                    }}
                  >
                    {executionFields.map(field => (
                      <FormField key={field.key} label={field.label} htmlFor={`live-${field.key}`}>
                        <div className="ai-security-input-unit">
                          <TextField id={`live-${field.key}`} name={field.key} type="number"
                            min={field.min} max={field.max} step={1} defaultValue={limits[field.key]}
                            required disabled={saving} />
                          {field.key === 'timeoutSeconds' && <span>sec</span>}
                        </div>
                      </FormField>
                    ))}
                    <div className="ui-form-field">
                      <span className="ui-form-field__label">Max file upload</span><strong>—</strong>
                    </div>
                  </form>
                ) : <dl className="ai-security-card-body ai-security-fields ai-security-readonly-fields">
                  {fields.map(([label, value]) => <div className="ui-form-field" key={label}>
                    <dt className="ui-form-field__label">{label}</dt><dd>{value}</dd>
                  </div>)}
                </dl>}
                {!limits && <div className="ai-security-card-body" role={failed ? 'alert' : 'status'}>
                  {failed ? 'Unable to load effective chat limits.'
                    : companyId.trim() ? 'Loading chat limits…' : 'Select a company to view chat limits.'}
                </div>}
                {(saveError || saved || (limits && !limits.canEdit)) && (
                  <div className="ai-security-card-body ai-security-feedback" role={saveError ? 'alert' : 'status'}>
                    {saveError ?? (saved ? 'Execution limits saved.' : 'Execution limits are read-only.')}
                  </div>
                )}
              </section>
              <section className="ai-security-card ai-security-budget">
                <header className="ai-security-card-heading">
                  <IconSettings /><div><h3>Budget Limits</h3><p>Company spend by UTC period</p></div>
                  {budget?.canEdit && <Button form="live-budget-limits-form" type="submit"
                    aria-label="Save budget" disabled={
                      budgetSaving ||
                      (!budgetDirty && budgetBehavior === budget.behavior)
                    }>
                    {budgetSaving ? 'Saving…' : 'Save'}
                  </Button>}
                </header>
                <form key={`${budget?.dailyUsd}:${budget?.monthlyUsd}`}
                  className="ai-security-card-body ai-security-budget-status"
                  aria-label="Company budget limits"
                  onSubmit={submitBudget}
                  {...(budget?.canEdit ? {
                    id: 'live-budget-limits-form',
                    onChange: (event: FormEvent<HTMLFormElement>) => {
                      const data = new FormData(event.currentTarget)
                      setBudgetDirty(budgetFields.some(({ key }) => {
                        const value = String(data.get(key) ?? '').trim()
                        return (value === '' ? null : Number(value)) !== budget[key]
                      }))
                      setBudgetSaved(false)
                      setBudgetError(null)
                    },
                  } : {})}>
                  {budgetFields.map(({ key, label, period }) => {
                    const status = budgetStatus?.[period]
                    const limit = budget ? budget[key] : status?.limitUsd ?? null
                    const spendPeriod = period === 'daily' ? 'Today' : 'This month'
                    const unknown = status?.unknownCostRequestCount ?? 0
                    const cost = status?.requestCount === 0 ? 'No usage'
                      : status?.knownCostUsd == null ? 'Unknown'
                        : (unknown > 0 ? '≥ ' : '') + formatBudgetStatusUsd(status.knownCostUsd)
                    const budgetLabel = <>
                      <span className="ai-security-budget-amount-label-full">{label}</span>
                      <span className="ai-security-budget-amount-label-short">{period === 'daily' ? 'Daily' : 'Monthly'}</span>
                    </>
                    return <div className="ai-security-budget-row" key={key}>
                      {budget?.canEdit ? <label htmlFor={`live-budget-${key}`}>{budgetLabel}</label> : <span>{budgetLabel}</span>}
                      <div className="ai-security-budget-amount">
                        {budget?.canEdit ? <TextField id={`live-budget-${key}`} name={key}
                          aria-label={`${label} in USD`} type="number"
                          min="0.01" max="9999999999.99" step="0.01"
                          defaultValue={budget[key] ?? ''} required disabled={budgetSaving} />
                          : <strong aria-label="Budget limit">{formatBudgetStatusUsd(limit)}</strong>}
                        {budget?.canEdit && <span>USD</span>}
                      </div>
                      {status && <div className="ai-security-budget-period" aria-label={`${spendPeriod} company spend (UTC)`}>
                        <span className="ai-security-budget-period-label">{spendPeriod}
                          {unknown > 0 && <Popover variant="info" label={`Incomplete costs for ${spendPeriod.toLowerCase()}`} trigger={<IconInfo />}>
                            <p>{unknown} {unknown === 1 ? 'request is' : 'requests are'} missing cost data. The amount includes recorded costs only.</p>
                          </Popover>}
                        </span>
                        <span className="ai-security-budget-result">
                        <strong className="ai-security-budget-cost">{cost}</strong>
                        {status.state === 'LIMIT_REACHED' && (
                          <strong role="status" title="Budget limit reached">
                            {budget?.behavior === 'block' && budget.enforcementEnabled
                              ? 'Limit reached'
                              : 'Warn'}
                          </strong>
                        )}
                        </span>
                      </div>}
                    </div>
                  })}
                  <div className="ai-security-budget-behavior">
                    <span>
                      <span className="ai-security-budget-label-full">When budget is reached</span>
                      <span className="ai-security-budget-label-short">At limit</span>
                    </span>
                    <div className="ai-security-budget-behavior-controls">
                    {budget?.canEdit ? (
                      <SidebarSelect
                        menuPortal
                        label="When budget is reached"
                        hideLabel
                        value={budgetBehavior}
                        options={[
                          { value: 'warn', label: 'Warn only' },
                          { value: 'block', label: 'Block new calls' },
                        ]}
                        disabled={budgetSaving}
                        onChange={value => {
                          if (value !== 'warn' && value !== 'block') return
                          setBudgetBehavior(value)
                          setBudgetSaved(false)
                          setBudgetError(null)
                        }}
                      />
                    ) : (
                      <strong>
                        {budget?.behavior === 'block'
                          ? 'Block new calls'
                          : 'Warn only'}
                      </strong>
                    )}
                    {budget && <span className="ai-security-budget-enforcement">
                      <span>{budget.enforcementEnabled ? 'Enforcement on' : 'Enforcement off'}</span>
                      <Popover variant="info" label="Budget enforcement details" trigger={<IconInfo />}>
                        <p>{budget.behavior === 'warn'
                        ? 'Administrators see a warning when the budget is reached. Calls can continue.'
                        : budget.enforcementEnabled
                          ? 'New model calls and pending MCP execution are checked against the company budget. Calls already in progress may still incur costs.'
                          : 'Block is saved, but enforcement is not enabled on this server. Calls are not blocked by this setting.'}</p>
                      </Popover>
                    </span>}
                    </div>
                  </div>
                </form>
                {(budgetError || budgetSaved || !budget || !budget.configured) && (
                  <div className="ai-security-card-body ai-security-feedback" role={budgetError ? 'alert' : 'status'}>
                    {budgetError ?? (budgetSaved ? 'Budget saved.'
                      : budget ? 'No budget configured.'
                        : companyId.trim() ? 'Loading budget settings…' : 'Select a company to view budget settings.')}
                  </div>
                )}
                {!budgetStatus && companyId.trim() && (
                  <p className="ai-security-card-body" role="status">
                    {budgetStatusFailed ? 'Budget status is unavailable.' : 'Loading budget status…'}
                  </p>
                )}
              </section>
              </div>
            </div>
          </div>
        </section>
      </div>
      {historyOpen && <SettingsDrawer open={historyOpen} title="Recent Policy Changes"
        description="Latest 50 execution limit, budget and sensitive action changes." closeLabel="Close policy history"
        onClose={() => setHistoryOpen(false)}>
        <PolicyHistory items={recentPolicyItems} />
      </SettingsDrawer>}
    </AiSettingsShell>
  )
}

function SecurityWorkspace({ companyId }: { companyId: string }) {
  const user = useAuthStore(s => s.user)
  const [snapshot, setSnapshot] = useState<SecuritySnapshot | null>(null), [draft, setDraft] = useState<SecurityPolicy | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState<string | null>(null), [message, setMessage] = useState<string | null>(null), [attempt, setAttempt] = useState(0), [busy, setBusy] = useState(false), [historyOpen, setHistoryOpen] = useState(false), [pending, setPending] = useState<SensitiveAction | null>(null), [errors, setErrors] = useState<Record<string, string>>({})
  const mounted = useRef(true), submitting = useRef(false)
  const scrollRef = useRef<HTMLDivElement>(null), formRef = useRef<HTMLFormElement>(null), recentRef = useRef<HTMLElement>(null)
  const [recentCount, setRecentCount] = useState(1)
  useLayoutEffect(() => {
    const scroll = scrollRef.current, form = formRef.current, recent = recentRef.current
    if (!scroll || !form || !recent) return
    let frame = 0
    function measure() {
      if (error || Object.keys(errors).length || !snapshot || snapshot.changes.length < 2) { setRecentCount(1); return }
      const second = recent!.querySelector<HTMLElement>('.ai-security-history li:nth-child(2)')
      if (!second) { setRecentCount(1); return }
      const list = second.parentElement!, body = list.parentElement!, header = recent!.querySelector('header')!
      const first = list.querySelector('li')!
      const listHeight = first.getBoundingClientRect().height + second.getBoundingClientRect().height
      const bodyStyle = getComputedStyle(body), cardStyle = getComputedStyle(recent!)
      const bodyHeight = listHeight + parseFloat(bodyStyle.paddingTop) + parseFloat(bodyStyle.paddingBottom)
      const headerHeight = header.getBoundingClientRect().height
      const twoRowHeight = (cardStyle.display === 'grid' ? Math.max(headerHeight, bodyHeight) : headerHeight + bodyHeight) + parseFloat(cardStyle.borderTopWidth) + parseFloat(cardStyle.borderBottomWidth)
      const bottom = form!.getBoundingClientRect().bottom - scroll!.getBoundingClientRect().top + scroll!.scrollTop + parseFloat(getComputedStyle(scroll!).paddingBottom)
      const withoutRecent = bottom - recent!.getBoundingClientRect().height
      setRecentCount(withoutRecent + twoRowHeight + 4 <= scroll!.clientHeight ? 2 : 1)
    }
    function schedule() { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure) }
    measure()
    const observer = new ResizeObserver(schedule)
    observer.observe(scroll); observer.observe(form); observer.observe(recent)
    window.addEventListener('resize', schedule)
    return () => { cancelAnimationFrame(frame); observer.disconnect(); window.removeEventListener('resize', schedule) }
  }, [snapshot, loading, error, errors, recentCount])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => { let active = true; setLoading(true); setError(null); void fetchSecurityPolicy(companyId).then(result => { if (active) { setSnapshot(result); setDraft(structuredClone(result.policy)); setErrors({}) } }).catch(e => { if (active) setError(e instanceof Error ? e.message : 'Unable to load settings.') }).finally(() => { if (active) setLoading(false) }); return () => { active = false } }, [companyId, attempt])
  const dirty = !!draft && !!snapshot && JSON.stringify(draft) !== JSON.stringify(snapshot.policy)
  useEffect(() => { if (!dirty) return; const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn) }, [dirty])
  function edit<K extends keyof SecurityPolicy>(key: K, value: SecurityPolicy[K]) { setDraft(previous => previous ? { ...previous, [key]: value } : previous); setErrors({}); setError(null) }
  async function save() { if (!draft || !snapshot || submitting.current) return; const validation = validateSecurityPolicy(draft); setErrors(validation); if (Object.keys(validation).length) return; submitting.current = true; setBusy(true); setError(null); try { const result = await saveSecurityPolicy(companyId, draft, snapshot.revision, user?.name ?? 'Current user'); if (mounted.current) { setSnapshot(result); setDraft(structuredClone(result.policy)); setMessage('Policy saved locally. Runtime enforcement is not connected.') } } catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : 'Unable to save policy.') } finally { submitting.current = false; if (mounted.current) setBusy(false) } }
  const count = snapshot ? SENSITIVE_ACTIONS.filter(a => snapshot.policy.confirmations[a.id]).length : 0
  const numeric = (key: 'steps' | 'calls' | 'timeout' | 'upload' | 'daily' | 'monthly', label: string, unit: string, max?: number) => <FormField label={label} htmlFor={'security-' + key} error={errors[key]}><div className="ai-security-input-unit"><TextField id={'security-' + key} type="number" min={key === 'daily' || key === 'monthly' ? '0.01' : '1'} max={max} step={key === 'daily' || key === 'monthly' ? '0.01' : '1'} required value={draft && Number.isFinite(draft[key]) ? String(draft[key]) : ''} disabled={busy} aria-invalid={!!errors[key]} aria-describedby={errors[key] ? 'security-' + key + '-error' : undefined} onChange={e => edit(key, e.target.value === '' ? NaN : Number(e.target.value))} /><span>{unit}</span></div></FormField>
  return <AiSettingsShell><FlashToasts message={message} onClearMessage={() => setMessage(null)} /><div className="ai-security-page"><section className="ai-security-frame">

    {snapshot ? <dl className="ai-security-summary"><div><dt>Security posture</dt><dd>{count === 5 ? 'Protected' : 'Review required'}</dd><small>{count}/5 confirmations required</small></div><div><dt>Runtime policy</dt><dd>{snapshot.policy.steps === 10 && snapshot.policy.calls === 20 && snapshot.policy.timeout === 60 && snapshot.policy.upload === 50 ? 'Standard' : 'Custom'}</dd><small>Saved execution limits</small></div><div><dt>Monthly budget</dt><dd>MYR {snapshot.policy.monthly.toLocaleString('en-MY')}</dd><small>{snapshot.policy.behavior === 'warn' ? 'Warn when reached' : 'Block new requests'}</small></div></dl> : null}
    <div className="ai-security-scroll" ref={scrollRef}>
      {loading ? <p role="status">Loading security settings…</p> : null}
      {error ? <div role="alert" className="ai-security-error"><p>{error}</p><Button variant="secondary" disabled={busy} onClick={() => setAttempt(v => v + 1)}>{draft ? 'Reload saved settings' : 'Retry'}</Button></div> : null}
      {!loading && draft && snapshot ? <form id="ai-security-form" ref={formRef} onSubmit={event => { event.preventDefault(); void save() }}>
        <div className="ai-security-grid">
          <section className="ai-security-card ai-security-sensitive"><header><IconShieldCheck /><div><h3>Sensitive Actions</h3><p>Require user confirmation before execution.</p></div></header><div className="ai-security-card-body">{SENSITIVE_ACTIONS.map(action => { const ActionIcon = actionIcons[action.id]; return <label className="ai-security-action" key={action.id}><span className={'ai-security-action-icon' + (['deleteData', 'permissions'].includes(action.id) ? ' is-sensitive' : '')} aria-hidden="true"><ActionIcon /></span><span className="ai-security-action-copy"><strong>{action.label}</strong><small>{action.description}</small></span><input type="checkbox" role="switch" aria-label={'Require confirmation for ' + action.label} checked={draft.confirmations[action.id]} disabled={busy} onChange={e => { if (!e.target.checked) setPending(action.id); else edit('confirmations', { ...draft.confirmations, [action.id]: true }) }} /></label> })}<p className="ai-security-note">ON means confirmation is required. These rules do not grant agents additional permissions.</p></div></section>
          <section className="ai-security-card ai-security-execution"><header><IconSpark /><div><h3>Execution Limits</h3><p>Bound each agent run.</p></div></header><div className="ai-security-card-body ai-security-fields">{numeric('steps', 'Max agent steps', 'steps', 1000)}{numeric('calls', 'Max tool calls', 'calls', 1000)}{numeric('timeout', 'Execution timeout', 'sec', 3600)}{numeric('upload', 'Max file upload', 'MB', 1024)}</div></section>
          <section className="ai-security-card"><header><IconSettings /><div><h3>Budget Limits</h3><p>Control spending limits.</p></div></header><div className="ai-security-card-body ai-security-fields">{numeric('daily', 'Daily budget', 'MYR', 1e9)}{numeric('monthly', 'Monthly budget', 'MYR', 1e9)}<FormField label="When limit reached" htmlFor="security-behavior" error={errors.behavior}><SidebarSelect menuPortal id="security-behavior" label="When limit reached" hideLabel options={[{ value: 'warn', label: 'Warn user' }, { value: 'block', label: 'Block new requests' }]} value={draft.behavior} onChange={value => edit('behavior', value as SecurityPolicy['behavior'])} disabled={busy} /></FormField><p className="ai-security-note">{draft.behavior === 'warn' ? 'Users receive a warning. Requests can continue after the budget is reached.' : 'New requests are blocked after the budget is reached.'}</p></div></section>
        </div>
        <section className="ai-security-card ai-security-changes" ref={recentRef}><header><h3>Recent Policy Changes</h3><Button variant="secondary" onClick={() => setHistoryOpen(true)}>View all</Button></header><div className="ai-security-card-body"><PolicyHistory items={snapshot.changes.slice(0, 2)} visibleCount={recentCount} /></div></section>
      </form> : null}
    </div>
    <footer className="ai-security-footer"><div role="status"><strong>{dirty ? 'Unsaved changes' : 'All changes saved'}</strong><small>{dirty ? 'Summary shows saved policy.' : 'Local demo · runtime enforcement not connected.'}</small></div><Button variant="secondary" disabled={!dirty || busy || loading} onClick={() => { if (snapshot) setDraft(structuredClone(snapshot.policy)); setErrors({}); setError(null) }}>Reset</Button><Button form="ai-security-form" type="submit" disabled={!dirty || busy || loading}>{busy ? 'Saving…' : 'Save Changes'}</Button></footer>
  </section></div>
    <SettingsDrawer open={historyOpen} title="Recent Policy Changes" description="Changes saved in this local demo." closeLabel="Close policy history" onClose={() => setHistoryOpen(false)}>{snapshot ? <PolicyHistory items={snapshot.changes} /> : null}</SettingsDrawer>
    <ConfirmDialog open={!!pending} title="Remove confirmation requirement?" description={'Agents would no longer need user confirmation for ' + (SENSITIVE_ACTIONS.find(a => a.id === pending)?.label.toLowerCase() ?? 'this action') + '.'} warning="This changes the draft only. Save Changes applies the policy." confirmLabel="Remove" cancelLabel="Keep required" onCancel={() => setPending(null)} onConfirm={() => { if (pending && draft) edit('confirmations', { ...draft.confirmations, [pending]: false }); setPending(null) }} />
  </AiSettingsShell>
}
function PolicyHistory({ items, visibleCount, showActor = true, compact = false, onOpen }: {
  items: PolicyChange[]
  visibleCount?: number
  showActor?: boolean
  compact?: boolean
  onOpen?: () => void
}) {
  if (!items.length) return <p className="ai-security-empty">No policy changes recorded yet. Saved changes will appear here.</p>

  return <ul className={'ai-security-history' + (compact ? ' ai-security-history--compact' : '') +
    (visibleCount === 1 ? ' ai-security-history--single' : '')}>
    {items.map((item, index) => {
      const description = `${item.before} → ${item.after}`
      const date = new Date(item.time)
      return <li key={item.id} aria-hidden={visibleCount !== undefined && index >= visibleCount ? true : undefined}>
        {compact ? <button type="button" className="ai-security-history-entry" onClick={onOpen}
          aria-label={`View policy history: ${item.field}, ${description}, ${date.toLocaleString()}`}>
          <span className="ai-security-dot" aria-hidden="true" />
          <strong title={item.field}>{item.field}</strong>
          <small title={description}>{description}</small>
          <time dateTime={item.time} title={date.toLocaleString()}>{date.toLocaleString('en-US', {
            year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit',
          })}</time>
        </button> : <>
          <span className="ai-security-dot" aria-hidden="true" />
          <div><strong>{item.field}</strong><small>{description}{showActor && ' · ' + item.actor}</small></div>
          <time dateTime={item.time}>{date.toLocaleString()}</time>
        </>}
      </li>
    })}
  </ul>
}
