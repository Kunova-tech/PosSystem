import type { ReactNode, RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { IconCircleCheck, IconPencil, IconPlus, IconShield, IconTrash, IconX } from '@/components/icons/Icons'
import { ApiError } from '@/services/httpClient'
import { Button } from '@/components/ui/Button'
import { DataTable } from '@/components/ui/DataTable'
import { TableHeaderWithFilterComponent } from '@/components/ui/TableHeaderWithFilterComponent'
import type { ActivityFilterOptions, ActivityQuery, ActivitySummary } from '../types/activity'
import type { ActivityFilters } from '../types/activity'

const actionIcon = {
  created: IconPlus,
  updated: IconPencil,
  deleted: IconTrash,
  login: IconShield,
  logout: IconShield,
} as const

type Sort = { key: ActivityQuery['sortBy']; direction: 'asc' | 'desc' }

type Props = {
  tableRef: RefObject<HTMLDivElement | null>
  isLoading: boolean
  pageSize: number
  autoPageSizeReady: boolean
  effectivePageSize: number
  events: ActivitySummary[]
  selectedId: string
  locale: string
  filters: ActivityFilters
  options: ActivityFilterOptions | null
  sort: Sort
  toggleSort: (key: ActivityQuery['sortBy']) => void
  applyHeaderFilter: (field: 'actor' | 'module' | 'action' | 'result', value: string) => void
  onSelectEvent: (id: string) => void
  error?: unknown
  onRetry: () => void
  companyId: string
  status: string
  total: number
}

export function ActivityEventsTable({
  tableRef, isLoading, pageSize, autoPageSizeReady, effectivePageSize,
  events, selectedId, locale, filters, options, sort,
  toggleSort, applyHeaderFilter, onSelectEvent, error, onRetry,
  companyId, status, total,
}: Props) {
  const { t } = useTranslation()

  function SortHeading({ field, children }: { field: ActivityQuery['sortBy']; children: ReactNode }) {
    const fieldLabel = t(field === 'occurredAt' ? 'activity.dateTime' : field === 'scope' ? 'activity.eventScope' : `activity.${field}`)
    return <button type="button" className="activity-sort-button" aria-label={t('activity.sortBy', { field: fieldLabel })} aria-pressed={sort.key === field} onClick={() => toggleSort(field)}>{children}<span aria-hidden="true">{sort.key === field && sort.direction === 'desc' ? '↓' : '↑'}</span></button>
  }

  return <DataTable className="activity-table-scroll identity-directory-scroll" tableClassName="activity-table" scrollRef={tableRef} ariaBusy={isLoading} ariaLabel={t('activity.logTitle')} beforeTable={isLoading && <span className="activity-loading-announcement" role="status">{t('activity.loading')}</span>}>
      <thead><tr>
        <th><SortHeading field="occurredAt">{t('activity.dateTime')} <span className="activity-timezone">(UTC+8)</span></SortHeading></th>
        <th><span className="activity-table-heading"><SortHeading field="actor">{t('activity.actor')}</SortHeading><TableHeaderWithFilterComponent label={t('activity.filterBy', { field: t('activity.actor') })} value={filters.actor} options={[{ value: 'all', label: t('activity.allActors') }, ...(options?.actors.map(actor => ({ value: actor.value, label: actor.label })) ?? [])]} onChange={value => applyHeaderFilter('actor', value)} /></span></th>

        <th><span className="activity-table-heading"><SortHeading field="module">{t('activity.module')}</SortHeading><TableHeaderWithFilterComponent label={t('activity.filterBy', { field: t('activity.module') })} value={filters.module} options={[{ value: 'all', label: t('activity.allModules') }, ...(options?.modules.map(value => ({ value, label: t(`activity.module.${value}`, { defaultValue: value }) })) ?? [])]} onChange={value => applyHeaderFilter('module', value)} /></span></th>
        <th><span className="activity-table-heading"><SortHeading field="action">{t('activity.action')}</SortHeading><TableHeaderWithFilterComponent label={t('activity.filterBy', { field: t('activity.action') })} value={filters.action} options={[{ value: 'all', label: t('activity.allActions') }, ...(options?.actions.map(value => ({ value, label: t(`activity.action.${value}`, { defaultValue: value }) })) ?? [])]} onChange={value => applyHeaderFilter('action', value)} /></span></th>
        <th><SortHeading field="target">{t('activity.target')}</SortHeading></th>
        <th><span className="activity-table-heading"><SortHeading field="result">{t('activity.result')}</SortHeading><TableHeaderWithFilterComponent label={t('activity.filterBy', { field: t('activity.result') })} value={filters.result} options={[{ value: 'all', label: t('activity.allResults') }, ...(options?.results.map(value => ({ value, label: t(`activity.result.${value}`, { defaultValue: value }) })) ?? [])]} onChange={value => applyHeaderFilter('result', value)} /></span></th>
      </tr></thead>
      <tbody inert={isLoading} aria-hidden={isLoading ? true : undefined} className={isLoading && events.length ? 'activity-table-refreshing' : undefined}>
        {pageSize === 0 && !autoPageSizeReady && <tr className="activity-measure-row" aria-hidden="true" style={{ visibility: 'hidden', borderBottom: '1px solid var(--activity-border)' }}>
          <td>00/00/0000, 00:00</td><td><span className="activity-actor"><span className="activity-avatar">AA</span><span className="activity-actor__name">{t('activity.actor')}</span></span></td>
          <td>{t('activity.module')}</td><td><span className="activity-action-icon"><IconPencil /></span>{t('activity.action')}</td><td>{t('activity.target')}</td><td><span className="activity-result"><IconCircleCheck />{t('activity.result')}</span></td>
        </tr>}
        {events.map(event => <ActivityRow key={event.id} event={event} selected={selectedId === event.id} locale={locale} onSelect={() => onSelectEvent(event.id)} />)}
        {isLoading && !events.length && Array.from({ length: Math.min(12, effectivePageSize) }, (_, row) => <tr className="activity-state-row activity-skeleton-row" key={`loading-${row}`}>
          {Array.from({ length: 6 }, (_, column) => <td key={column}>{column === 1 ? <span className="activity-actor"><span className="activity-skeleton activity-skeleton--avatar" /><span className="activity-skeleton activity-skeleton--text" /></span> : <span className="activity-skeleton activity-skeleton--text" />}</td>)}
        </tr>)}
        {Boolean(error) && <tr className="activity-state-row"><td colSpan={6}><ActivityReadState error={error} onRetry={onRetry} /></td></tr>}
        {!companyId && <tr className="activity-state-row"><td colSpan={6} className="activity-empty">{t('activity.selectCompany')}</td></tr>}
        {status === 'ready' && !error && total === 0 && <tr className="activity-state-row"><td colSpan={6} className="activity-empty" role="status">{t('activity.empty')}</td></tr>}
      </tbody>
  </DataTable>
}

function ActivityRow({ event, selected, locale, onSelect }: { event: ActivitySummary; selected: boolean; locale: string; onSelect: () => void }) {
  const { t } = useTranslation()
  const ActionIcon = actionIcon[event.action]
  return <tr className={selected ? 'is-selected' : undefined} aria-selected={selected} tabIndex={0} onClick={onSelect} onKeyDown={keyEvent => { if (keyEvent.key === 'Enter' || keyEvent.key === ' ') { keyEvent.preventDefault(); onSelect() } }}>
    <td className="activity-time"><time dateTime={event.occurredAt} title={formatDateTime(event.occurredAt, locale) + ' (UTC+8)'}>{formatDateTime(event.occurredAt, locale)}</time></td>
    <td><span className="activity-actor" title={event.actor}><span className="activity-avatar">{event.initials}</span><span className="activity-actor__name" tabIndex={0}>{event.actor}</span></span></td>

    <td className="activity-module">{t(event.moduleKey)}</td>
    <td><span className={`activity-action-icon activity-action-icon--${event.action}`}><ActionIcon aria-hidden="true" /></span><span className="activity-action-label">{t(event.actionKey)}</span></td>
    <td className="activity-target" title={event.target} tabIndex={0}>{event.target}</td>
    <td><span className={`activity-result activity-result--${event.result}`}>{event.result === 'success' ? <IconCircleCheck aria-hidden="true" /> : <IconX aria-hidden="true" />}{t(`activity.result.${event.result}`)}</span></td>
  </tr>
}

function formatDateTime(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Singapore' }).format(new Date(value))
}



function ActivityReadState({ loading = false, error, onRetry, compact = false }: { loading?: boolean; error?: unknown; onRetry?: () => void; compact?: boolean }) {
  const { t } = useTranslation()
  const status = error instanceof ApiError ? error.status : undefined
  const title = loading ? 'activity.loading' : status === 401 ? 'activity.sessionExpired' : status === 403 ? 'activity.accessDenied' : status === 404 ? 'activity.notAvailable' : 'activity.loadFailed'
  const retryable = !loading && ![401, 403, 404].includes(status ?? 0)
  return <div className={'activity-read-state' + (compact ? ' activity-read-state--compact' : '')} role={loading ? 'status' : 'alert'}><p>{t(title)}</p>{!loading && <p className="activity-read-state__message">{error instanceof ApiError ? error.message : t('activity.loadError')}</p>}{retryable && onRetry && <Button variant="secondary" onClick={onRetry}>{t('activity.retry')}</Button>}</div>
}
