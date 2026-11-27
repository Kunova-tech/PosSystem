import { SearchField } from '@/components/ui/SearchField'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { IconCircleCheck, IconPencil, IconPlus, IconShield, IconTrash, IconX } from '@/components/icons/Icons'
import { Button } from '@/components/ui/Button'
import { DateRangeField } from '@/components/ui/DateRangeField'
import { presetRange } from '@/components/ui/dateRange'
import { FormField } from '@/components/ui/FormField'
import { TablePagination } from '@/components/ui/TablePagination'
import { TablePanel } from '@/components/ui/TablePanel'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { ActivityEventsTable } from './ActivityEventsTable'
import { ApiError } from '@/services/httpClient'
import { useAuthStore } from '@/stores/authStore'
import { useCompanyStore } from '@/stores/companyStore'
import { useActivityDetail, useActivityFilters, useActivityPage } from '../hooks/useActivityApi'
import type { ActivityEvent, ActivityFilters, ActivityQuery, ActivitySummary } from '../types/activity'
import './IdentityPage.css'
import './ActivityPage.css'

type Filters = ActivityFilters
function initialFilters(): Filters {
  return { query: '', actor: 'all', module: 'all', action: 'all', result: 'all', ...presetRange(7, new Date(), 'Asia/Singapore') }
}

const actionIcon = {
  created: IconPlus,
  updated: IconPencil,
  deleted: IconTrash,
  login: IconShield,
  logout: IconShield,
} as const

function formatDateTime(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Singapore' }).format(new Date(value))
}

function eventScopeLabel(event: ActivitySummary | ActivityEvent, t: (key: string) => string) {
  if (event.scopeKind === 'merchant') return t('activity.merchantEvent')
  if (event.scopeKind === 'group') return event.groupName || event.groupId || event.company
  return event.company
}

export function ActivityPage() {
  const { t } = useTranslation()
  const companyId = useCompanyStore(state => state.companyId)
  const groupId = useCompanyStore(state => state.selectedGroupId)
  if (!companyId && !groupId) return <section className="activity-page"><div className="activity-select-scope" role="status"><p>{t('activity.selectScope')}</p></div></section>
  return <ScopedActivityPage key={JSON.stringify([companyId, groupId])} />
}

function ScopedActivityPage() {
  const { t, i18n } = useTranslation()
  const [filterError, setFilterError] = useState('')
  const defaultFilters = useRef<Filters | null>(null)
  if (!defaultFilters.current) defaultFilters.current = initialFilters()
  const [draft, setDraft] = useState<Filters>(() => defaultFilters.current!)
  const [filters, setFilters] = useState<Filters>(() => defaultFilters.current!)
  const hasUnappliedFilters = (Object.keys(draft) as (keyof Filters)[]).some(key => draft[key] !== filters[key])
  const defaults = defaultFilters.current!
  const hasActiveFilters = Boolean(
    filters.query.trim() || filters.actor !== 'all' || filters.module !== 'all' ||
    filters.action !== 'all' || filters.result !== 'all' ||
    filters.from !== defaults.from || filters.to !== defaults.to,
  )
  const activeCompanyId = useCompanyStore(state => state.companyId)
  const selectedGroupId = useCompanyStore(state => state.selectedGroupId)
  const groups = useCompanyStore(state => state.groups)
  const companyPickerOpen = useCompanyStore(state => state.panelOpen || state.pinnedGroupId !== null)
  const accessToken = useAuthStore(state => state.accessToken)
  const userId = useAuthStore(state => state.user?.id)

  const fixedGroup = !activeCompanyId && Boolean(selectedGroupId)
  const currentGroupId = selectedGroupId ?? ''
  const currentGroupName = groups.find(group => group.id === selectedGroupId)?.name ?? ''
  const companyId = fixedGroup ? currentGroupId : activeCompanyId || ''
  const activityScope = fixedGroup
    ? { scopeKind: 'group' as const, scopeId: currentGroupId, scopeName: currentGroupName }
    : { scopeKind: 'company' as const, scopeId: activeCompanyId || '' }
  const scope = JSON.stringify([activityScope, userId, accessToken])

  const [selection, setSelection] = useState<{ id: string; scope: string } | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(0)
  const [sort, setSort] = useState<{ key: ActivityQuery['sortBy']; direction: 'asc' | 'desc' }>({ key: 'occurredAt', direction: 'desc' })
  const [autoPageSize, setAutoPageSize] = useState(10)
  const [autoPageSizeReady, setAutoPageSizeReady] = useState(false)
  const tableRef = useRef<HTMLDivElement>(null)
  const autoFitMeasurement = useRef<{
    width: number
    height: number
    language: string
    capacity: number
  } | null>(null)
  const effectivePageSize = pageSize || autoPageSize
  const list = useActivityPage(
    { ...activityScope, ...filters, page, pageSize: effectivePageSize, sortBy: sort.key, sortDirection: sort.direction },
    pageSize !== 0 || autoPageSizeReady
  )
  const filterOptions = useActivityFilters(activityScope)
  const authorizationError = [list.error, filterOptions.error].find(error => error instanceof ApiError && [401, 403].includes(error.status ?? 0))
  const blocked = Boolean(authorizationError)
  const loadError = authorizationError ?? list.error
  const selectedId = selection?.scope === scope && !blocked ? selection.id : ''
  const detail = useActivityDetail(activityScope, selectedId)
  const displayData = list.data ?? list.previousData
  const pagedEvents = blocked ? [] : displayData?.items ?? []
  const total = blocked ? 0 : displayData?.total ?? 0
  const isLoading = !blocked && Boolean(companyId) && (
    (pageSize === 0 && !autoPageSizeReady) || list.status === 'loading'
  )
  const pageCount = Math.max(1, Math.ceil(total / effectivePageSize))
  const currentPage = list.data?.page ?? Math.min(page, pageCount)
  const options = filterOptions.data

  useEffect(() => {
    const defaults = initialFilters()
    defaultFilters.current = defaults
    setDraft(defaults); setFilters(defaults); setPage(1); setSelection(null); setFilterError('')
  }, [scope])
  useEffect(() => { if (list.data && list.data.page !== page) setPage(list.data.page) }, [list.data, page])

  useEffect(() => { setPage(1) }, [effectivePageSize])
  useEffect(() => { if (tableRef.current) tableRef.current.scrollTop = 0 }, [currentPage, effectivePageSize])
  useLayoutEffect(() => {
    if (autoPageSizeReady || pageSize !== 0 || companyPickerOpen) return
    const container = tableRef.current
    const table = container?.querySelector('table')
    const probe = table?.querySelector<HTMLTableRowElement>('.activity-measure-row')
    if (!container || !table || !probe) return

    function measureInitialCapacity() {
      if (!container || !table || !probe) return
      const companyState = useCompanyStore.getState()
      if (companyState.panelOpen || companyState.pinnedGroupId !== null) return
      const headerHeight = table.querySelector('thead')?.getBoundingClientRect().height ?? 0
      const rowHeight = probe.getBoundingClientRect().height
      const availableHeight = container.clientHeight - headerHeight
      if (rowHeight <= 0 || availableHeight <= 0) return
      const capacity = Math.min(200, Math.max(1, Math.floor(availableHeight / rowHeight)))
      autoFitMeasurement.current = {
        width: container.clientWidth,
        height: container.clientHeight,
        language: i18n.language,
        capacity,
      }
      setAutoPageSize(capacity)
      setAutoPageSizeReady(true)
    }

    const observer = new ResizeObserver(measureInitialCapacity)
    observer.observe(container)
    measureInitialCapacity()
    return () => observer.disconnect()
  }, [autoPageSizeReady, pageSize, companyPickerOpen, i18n.language])
  useEffect(() => {
    const container = tableRef.current
    const table = container?.querySelector('table')
    if (!container || !table) return
    if (pageSize !== 0) {
      autoFitMeasurement.current = null
      table.style.removeProperty('height')
      table.querySelector('thead')?.style.removeProperty('height')
      table.querySelectorAll<HTMLTableRowElement>('tbody tr').forEach(row => row.style.removeProperty('height'))
      return
    }
    // Hover previews temporarily add/remove the company strip without changing
    // the selected scope. Do not turn those layout changes into API requests.
    if (companyPickerOpen || isLoading || !pagedEvents.length) return
    let timer: ReturnType<typeof setTimeout> | undefined
    function measure() {
      if (!container || !table) return
      const companyState = useCompanyStore.getState()
      if (companyState.panelOpen || companyState.pinnedGroupId !== null) return
      const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>('tbody tr:not(.activity-state-row)'))
      if (!rows.length) return
      const width = container.clientWidth
      const height = container.clientHeight
      // Measure natural rows before distributing space, so fitted heights do not
      // feed back into the capacity calculation on the next resize.
      table.style.height = 'auto'
      const header = table.querySelector('thead')
      if (header) header.style.height = 'auto'
      rows.forEach(row => { row.style.height = 'auto' })
      // Never retain a fitted row height across resize, page or request changes.
      // Even a single remaining row must be measured at its intrinsic height.
      const rowHeight = Math.max(1, ...rows.map(row => row.getBoundingClientRect().height))
      const headerHeight = header?.getBoundingClientRect().height ?? 0
      const availableHeight = height - headerHeight
      if (availableHeight <= 0 || !rows.length) return
      const previous = autoFitMeasurement.current
      // Keep capacity stable across loading and partial pages at the same size.
      // Cache only capacity, never a stretched row height.
      const capacity = previous?.width === width && previous.height === height && previous.language === i18n.language
        ? previous.capacity
        : Math.min(200, Math.max(1, Math.floor(availableHeight / rowHeight)))
      autoFitMeasurement.current = { width, height, language: i18n.language, capacity }
      setAutoPageSize(current => current === capacity ? current : capacity)
      if (rows.length <= capacity) {
        const fittedHeight = availableHeight / capacity
        if (header) header.style.height = `${headerHeight}px`
        rows.forEach(row => { row.style.height = `${fittedHeight}px` })
        // Full pages fill the viewport; partial pages keep the same row height.
        table.style.height = `${headerHeight + fittedHeight * rows.length}px`
      }
    }
    function scheduleMeasure() {
      clearTimeout(timer)
      timer = setTimeout(measure, 150)
    }
    const observer = new ResizeObserver(scheduleMeasure)
    observer.observe(container)
    scheduleMeasure()
    return () => {
      observer.disconnect()
      clearTimeout(timer)
      // Retain fitted sizes during previews/requests; the next measurement
      // resets them before reading natural heights. Manual mode clears them above.
    }
  }, [pageSize, currentPage, effectivePageSize, pagedEvents.length, isLoading, i18n.language, companyPickerOpen])

  function applyFilters(next: Filters) {
    if (next.from && next.to && next.from > next.to) { setFilterError(t('activity.invalidDateRange')); return }
    setFilterError('')
    setDraft(next)
    setFilters(next)
    setPage(1)
    setSelection(null)
  }
  function submitFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    applyFilters(draft)
  }

  function resetFilters() {
    setFilterError('')
    const defaults = initialFilters()
    defaultFilters.current = defaults
    setDraft(defaults)
    setFilters(defaults)
    setPage(1)
    setSelection(null)
  }

  const setField = (field: keyof Filters, value: string) => setDraft(current => ({ ...current, [field]: value }))
  function applyHeaderFilter(field: 'actor' | 'module' | 'action' | 'result', value: string) {
    setDraft(current => ({ ...current, [field]: value }))
    setFilters(current => ({ ...current, [field]: value }))
    setPage(1)
    setSelection(null)
    setFilterError('')
  }
  function toggleSort(key: ActivityQuery['sortBy']) {
    setSort(current => ({ key, direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc' }))
    setPage(1)
  }
  const locale = i18n.language === 'zh-CN' ? 'zh-CN' : 'en-GB'

  return (
    <section className="activity-page">
      <div className={`activity-content${selectedId ? ' activity-content--details-open' : ''}`}>
        <TablePanel className="activity-log" aria-busy={isLoading} header={<header className="ui-table-panel__header activity-log__header">
          <TableToolbar panel className="activity-filter-panel" onSubmit={submitFilters}
            search={<SearchField id="activity-query" maxLength={500} value={draft.query} onChange={event => setField('query', event.target.value)} placeholder={t('activity.searchPlaceholder')} aria-label={t('activity.search')} />}
            filters={<FormField label={t('activity.dateRange')} htmlFor="activity-range" className="activity-date-range"><DateRangeField id="activity-range" label={t('activity.dateRange')} timeZone="Asia/Singapore" value={{ from: draft.from, to: draft.to }} onChange={range => setDraft(current => ({ ...current, ...range }))} onApply={range => applyFilters({ ...draft, ...range })} /></FormField>}
            actions={hasActiveFilters && <Button variant="secondary" onClick={resetFilters}><IconX aria-hidden="true" />{t('activity.reset')}</Button>}
          >
            {filterOptions.error && !blocked && list.status === 'ready' && <ActivityReadState error={filterOptions.error} onRetry={filterOptions.retry} compact />}
            {filterError && <p className="activity-filter-error" role="alert">{filterError}</p>}
            <div className="activity-filter-pending" role="status" aria-live="polite">{hasUnappliedFilters && <span>{t('activity.unappliedFilters')}</span>}</div>
          </TableToolbar>
        </header>}>
          <ActivityEventsTable
            tableRef={tableRef} isLoading={isLoading} pageSize={pageSize} autoPageSizeReady={autoPageSizeReady}
            effectivePageSize={effectivePageSize} events={pagedEvents} selectedId={selectedId}
            locale={locale} filters={filters} options={options} sort={sort} toggleSort={toggleSort}
            applyHeaderFilter={applyHeaderFilter} onSelectEvent={id => setSelection({ id, scope })}
            error={loadError} onRetry={list.retry} companyId={companyId} status={list.status} total={total}
          />
          {companyId && !blocked && <div className="activity-pagination-slot" inert={isLoading || list.status !== 'ready'} aria-busy={isLoading}><TablePagination id="activity-page-size" total={total} pageSize={pageSize} autoPageSize={autoPageSize} effectivePageSize={effectivePageSize} currentPage={currentPage} pageCount={pageCount} pagesLabel={t('activity.pagesLabel')} translationPrefix="activity" onPageSizeChange={size => { setPageSize(size); setPage(1) }} onPageChange={setPage} /></div>}
        </TablePanel>

        {selectedId && (detail.data ? <ActivityDetails event={detail.data} locale={locale} onClose={() => setSelection(null)} /> : <aside className="activity-details" aria-label={t('activity.detailsTitle')} aria-busy={detail.status === 'loading'}>
          <header className="activity-details__pending-header"><h2>{t('activity.detailsTitle')}</h2><Button variant="ghost" size="icon" onClick={() => setSelection(null)} aria-label={t('activity.closeDetails')}><IconX aria-hidden="true" /></Button></header>
          <div className="activity-details__scroll"><ActivityReadState loading={detail.status === 'loading'} error={detail.error} onRetry={detail.retry} /></div>
        </aside>)}

      </div>
    </section>
  )
}

function ActivityReadState({ loading = false, error, onRetry, compact = false }: { loading?: boolean; error?: unknown; onRetry?: () => void; compact?: boolean }) {
  const { t } = useTranslation()
  const status = error instanceof ApiError ? error.status : undefined
  const title = loading ? 'activity.loading' : status === 401 ? 'activity.sessionExpired' : status === 403 ? 'activity.accessDenied' : status === 404 ? 'activity.notAvailable' : 'activity.loadFailed'
  const retryable = !loading && ![401, 403, 404].includes(status ?? 0)
  return <div className={'activity-read-state' + (compact ? ' activity-read-state--compact' : '')} role={loading ? 'status' : 'alert'}>
    <p>{t(title)}</p>
    {!loading && <p className="activity-read-state__message">{error instanceof ApiError ? error.message : t('activity.loadError')}</p>}
    {retryable && onRetry && <Button variant="secondary" onClick={onRetry}>{t('activity.retry')}</Button>}
  </div>
}

function ActivityDetails({
  event,
  locale,
  onClose,
}: {
  event: ActivityEvent
  locale: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const ActionIcon = actionIcon[event.action]

  return (
    <aside
      className="activity-details"
      aria-label={t('activity.detailsTitle')}
    >
      <header className="activity-details__header">
        <div className="activity-details__event-icon">
          <ActionIcon aria-hidden="true" />
          <span
            className={
              `activity-details__result-dot activity-details__result-dot--${event.result}`
            }
          />
        </div>

        <div className="activity-details__heading">
          <h2>
            {t(event.actionKey)}
            {event.target && event.target !== '—' && (
              <> · {event.target}</>
            )}
          </h2>

          <p className="activity-details__actor">{event.actor}</p>

          <p>
            <time dateTime={event.occurredAt}>
              {formatDateTime(event.occurredAt, locale)} (UTC+8)
            </time>
          </p>
        </div>

        <Button
          variant="ghost"
          size="icon"
          className="activity-details__close"
          onClick={onClose}
          aria-label={t('activity.closeDetails')}
        >
          <IconX aria-hidden="true" />
        </Button>
      </header>

      <div
        className="activity-details__scroll"
        tabIndex={0}
        role="region"
        aria-label={t('activity.detailsTitle')}
      >
        <section className="activity-detail-card">
          <h3>{t('activity.actorInformation')}</h3>

          <div className="activity-detail-actor">
            <span className="activity-avatar activity-avatar--large">
              {event.initials}
            </span>

            <span>
              <strong>{event.actor}</strong>
              {event.email && <small>{event.email}</small>}
            </span>
          </div>
        </section>

        <section className="activity-detail-card">
          <h3>{t('activity.actionInformation')}</h3>

          <DetailLine
            label={t('activity.module')}
            value={t(event.moduleKey)}
          />

          <DetailLine
            label={t('activity.action')}
            value={t(event.actionKey)}
          />

          <DetailLine
            label={t('activity.target')}
            value={event.target}
          />

          <DetailLine
            label={t('activity.result')}
            value={
              <span className={`activity-result activity-result--${event.result}`}>
                {event.result === 'success'
                  ? <IconCircleCheck aria-hidden="true" />
                  : <IconX aria-hidden="true" />}
                {t(`activity.result.${event.result}`)}
              </span>
            }
          />
        </section>

        <section className="activity-detail-card">
          <h3>{t('activity.changeDetails')}</h3>

          {event.changesUnavailable ? (
            <p className="activity-change-label" role="status">
              {t('activity.detailsUnavailable')}
            </p>
          ) : event.changes.length === 0 ? (
            <p className="activity-change-label">
              {t('activity.noDisplayableChanges')}
            </p>
          ) : (
            <>
              <p className="activity-change-label">
                {t('activity.changedFields')}
              </p>

              {event.changes.map(change => (
                <div className="activity-change" key={change.field}>
                  <span>
                    {t(change.labelKey, { defaultValue: change.field })}
                  </span>

                  <div>
                    {!change.singleValue && (
                      <>
                        <code>
                          {change.before || t('activity.emptyValue')}
                        </code>
                        <b aria-hidden="true">→</b>
                      </>
                    )}

                    <code
                      className={
                        change.singleValue
                          ? undefined
                          : 'activity-change__after'
                      }
                    >
                      {change.after || t('activity.emptyValue')}
                    </code>
                  </div>
                </div>
              ))}
            </>
          )}
        </section>

        <section className="activity-detail-card activity-detail-card--meta">
          <h3>{t('activity.additionalInformation')}</h3>

          <DetailLine
            label={t('activity.eventScope')}
            value={eventScopeLabel(event, t)}
          />

          <DetailLine
            label={t('activity.resourceType')}
            value={t(event.resourceKey)}
          />

          <DetailLine
            label={t('activity.recordId')}
            value={event.id}
          />

          {event.eventCode && (
            <>
              <DetailLine
                label={t('activity.eventCode')}
                value={event.eventCode}
              />

            </>
          )}
        </section>
      </div>
    </aside>
  )
}

function DetailLine({ label, value }: { label: string; value: ReactNode }) {
  return <div className="activity-detail-line"><span>{label}</span><strong>{value}</strong></div>
}
