import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { IconEye, IconRefresh } from '@/components/icons/Icons'
import { Button } from '@/components/ui/Button'
import { DateRangeField } from '@/components/ui/DateRangeField'
import { presetRange } from '@/components/ui/dateRange'
import { SearchField } from '@/components/ui/SearchField'
import { SelectField } from '@/components/ui/SelectField'
import { TablePanel } from '@/components/ui/TablePanel'
import { PosDirectoryState } from '../components/PosDirectoryState'
import { SalesReceipt } from '../components/PaymentSuccessDialog'
import { usePosCatalog } from '../hooks/usePosCatalog'
import { posOwnerKey, type PosCatalogContext } from '../services/posCatalogService'
import { groupOrderUnits } from '../services/orderHistory'
import { money } from '../services/paymentDraft'
import { fetchPaymentMethods, type PaymentMethod } from '../services/paymentService'
import type { PaymentReceipt } from '../services/paymentSubmission'
import { paymentClock } from '../services/paymentTime'
import { availableHistoryPage, cents, fetchHistory, fetchHistoryReceipt, groupTenders,
  type HistoryEntry, type HistoryFilters, type HistoryPage } from '../services/paymentHistory'
import './CategoriesPage.css'
import './PosDirectory.css'
import './PaymentsPage.css'

const allDates = { keyword: '', from: '', to: '', method: '', page: 1, today: false }

export function PaymentsPage() {
  const { catalog, loading, error, retry } = usePosCatalog()
  const { t } = useTranslation()
  if (loading) return <PosDirectoryState message={t('pos.loadingPosCatalog')} />
  if (error) return <PosDirectoryState message={t('pos.couldNotLoadPosCatalog')} error onRetry={retry} />
  if (!catalog) return <p>{t('pos.selectCompanyOrGroup')}</p>
  return <HistoryDirectory key={posOwnerKey(catalog) + ':' + catalog.catalogId} catalog={catalog} />
}

function HistoryDirectory({ catalog }: { catalog: PosCatalogContext }) {
  const { t } = useTranslation()
  const [filters, setFilters] = useState(() => ({
    ...allDates, ...presetRange('today', new Date(), paymentClock().timeZone), today: true,
  }))
  const [query, setQuery] = useState('')
  const [revision, refresh] = useState(0)
  const [methods, setMethods] = useState<PaymentMethod[] | null>([])
  const [data, setData] = useState<HistoryPage>()
  const [lastZone, setLastZone] = useState('')
  const clock = paymentClock(data?.timeZone ?? lastZone)
  const [failed, setFailed] = useState(false)
  const [selected, select] = useState('')
  const reload = () => refresh(value => value + 1)
  const change = (patch: Partial<HistoryFilters & { today: boolean }>) => setFilters(prev => ({ ...prev, page: 1, ...patch }))

  useEffect(() => {
    if (query === filters.keyword) return
    const timer = setTimeout(() => setFilters(prev => ({ ...prev, keyword: query, page: 1 })), 300)
    return () => clearTimeout(timer)
  }, [query, filters.keyword])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void fetchPaymentMethods(catalog, signal, false)
      .then(rows => { if (!signal.aborted) setMethods(rows) })
      .catch(() => { if (!signal.aborted) setMethods(null) })
    return () => controller.abort()
  }, [catalog, revision])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setFailed(false)
    setData(undefined)
    select('')
    void fetchHistory(catalog, filters, signal)
      .then(result => {
        if (signal.aborted) return
        const zone = paymentClock(result.timeZone).timeZone
        setLastZone(zone)
        // The first response supplies the business zone. Never display a different day's totals.
        if (filters.today) {
          const today = presetRange('today', new Date(), zone)
          if (filters.from !== today.from) {
            setFilters(prev => prev === filters ? { ...prev, ...today, page: 1 } : prev)
            return
          }
        }
        const page = availableHistoryPage(result)
        if (page !== result.page) {
          setFilters(prev => prev === filters ? { ...prev, page } : prev)
          return
        }
        setData(result)
      })
      .catch(() => { if (!signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [catalog, filters, revision])

  const active = data?.items.find(item => item.paymentId === selected) ?? data?.items[0]
  const pages = data ? Math.ceil(data.totalCount / data.size) : 0
  const method = methods?.find(row => String(row.id) === filters.method)
  const options = [
    { value: '', label: t('pos.historyAllMethods') },
    ...(methods ?? []).map(row => ({ value: String(row.id), label: row.name })),
    { value: 'MIXED', label: t('pos.historyMixed') },
    { value: 'FREE', label: t('pos.historyFree') },
  ]
  return <main className="pos-categories payment-history">
    <TablePanel className="pos-categories__panel" aria-label={t('pos.historyTitle')}>
      <div className="ph-tools">
        <SearchField aria-label={t('pos.historySearch')} placeholder={t('pos.historySearch')} value={query}
          maxLength={255} onChange={event => setQuery(event.target.value)} />
        <div inert={!data && !lastZone}>
          <DateRangeField id="payment-dates" label={t('pos.historyDates')} timeZone={clock.timeZone}
            value={{ from: filters.from, to: filters.to }} onChange={range => change({ ...range, today: false })} />
        </div>
        <SelectField id="payment-method" label={t('pos.payMethods')} value={filters.method}
          options={options} onChange={method => change({ method })} />
        <Button variant="ghost" onClick={() => { setQuery(''); setFilters(allDates) }}>{t('pos.historyClear')}</Button>
        <Button variant="secondary" size="icon" aria-label={t('pos.historyRefresh')} onClick={reload}><IconRefresh /></Button>
      </div>
      {!methods && <div role="alert">{t('pos.payFailed')} <Button variant="ghost" onClick={reload}>{t('pos.retry')}</Button></div>}
      {failed ? <PosDirectoryState error message={t('pos.historyError')} onRetry={reload} />
        : !data ? <PosDirectoryState message={t('pos.historyLoading')} />
        : <div className="ph-layout">
          <div className="ph-list">
            {data.items.map((item, index) => {
              const groups = groupTenders(item.tenders)
              const label = groups.length > 1 ? t('pos.historyMixed') : groups[0]?.name ?? t('pos.historyFree')
              return <Fragment key={item.paymentId}>
                {(!index || clock.dateOf(item.paidAt) !== clock.dateOf(data.items[index - 1].paidAt)) &&
                  <div className="ph-day">{clock.dateOf(item.paidAt)}</div>}
                <button type="button" className="ph-record" aria-pressed={item === active} title={item.receiptNumber}
                  onClick={() => select(item.paymentId)}>
                  <span>{clock.timeOf(item.paidAt)} · {item.tableName}</span><b>{money(cents(item.matchedAmount))}</b>
                  <small>#{item.receiptNumber.slice(-4)}</small><small>{label}</small>
                </button>
              </Fragment>
            })}
            {pages > 1 && <div className="ph-paging">
              <Button variant="secondary" size="icon" aria-label={t('pos.historyPrev')} disabled={data.page <= 1}
                onClick={() => change({ page: data.page - 1 })}>←</Button>
              {data.page} / {pages}
              <Button variant="secondary" size="icon" aria-label={t('pos.historyNext')} disabled={data.page >= pages}
                onClick={() => change({ page: data.page + 1 })}>→</Button>
            </div>}
            <div className="ph-row ph-summary" role="status"><span>{t('pos.historyCount', { count: data.totalCount })}</span>
              <b>{method?.name} {t('pos.historyTotal')} · {money(cents(data.totalAmount))}</b></div>
          </div>
          {active ? <HistoryDetail key={active.paymentId} item={active} catalog={catalog} timestamp={clock.timestamp(active.paidAt)} />
            : <PosDirectoryState message={t('pos.historyEmpty')} />}
        </div>}
    </TablePanel>
  </main>
}

function HistoryDetail({ item, catalog, timestamp }: { item: HistoryEntry; catalog: PosCatalogContext; timestamp: string }) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const [view, setView] = useState(false)
  const [receipt, setReceipt] = useState<PaymentReceipt>()
  const [failed, setFailed] = useState(false)
  const [revision, reload] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const needed = expanded || view
  const groups = groupTenders(item.tenders)

  useEffect(() => {
    if (!needed || receipt) return
    const controller = new AbortController()
    const { signal } = controller
    setFailed(false)
    void fetchHistoryReceipt(catalog, item, signal)
      .then(result => { if (!signal.aborted) setReceipt(result) })
      .catch(() => { if (!signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [catalog, item, needed, receipt, revision])

  useEffect(() => {
    if (!view) return
    const node = dialog.current
    node?.showModal()
    return () => node?.close()
  }, [view])

  const pending = failed ? <PosDirectoryState message={t('pos.historyError')} error onRetry={() => reload(n => n + 1)} />
    : <PosDirectoryState message={t('pos.historyLoading')} />
  return <section className="ph-detail" aria-label={t('pos.slipPayment')}>
    <div className="ph-row">
      <div><small>{item.receiptNumber}</small><div className="ph-total">{money(cents(item.totalAmount))}</div>
        <small>{timestamp} · {item.tableName} · {item.cashierName}</small></div>
      <Button onClick={() => setView(true)}><IconEye />{t('pos.viewReceipt')}</Button>
    </div>
    <div className="ph-methods">
      {!groups.length && t('pos.freeComplete')}
      {groups.map(group => <div key={group.id}>
        <div className="ph-row"><b>{group.name}{group.count > 1 && ' × ' + group.count}</b>
          {groups.length > 1 && <b>{money(group.applied)}</b>}</div>
        {group.received > group.applied && <small className="ph-row">
          <span>{t('pos.payCash')} {money(group.received)}</span>
          <span>{t('pos.payChange')} {money(group.received - group.applied)}</span>
        </small>}
      </div>)}
      {groups.length < item.tenders.length && <details><summary>{t('pos.historyBreakdown')} · {item.tenders.length}</summary>
        {item.tenders.map((part, index) => <div key={index}>
          <div className="ph-row"><span>{index + 1} · {part.methodName}</span>{money(cents(part.appliedAmount))}</div>
          {part.methodType === 'CASH' && <small>{t('pos.payCash')} {money(cents(part.receivedAmount))} · {t('pos.payChange')} {money(cents(part.receivedAmount) - cents(part.appliedAmount))}</small>}
        </div>)}
      </details>}
    </div>
    <details onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>{t('pos.historyItems')}{receipt && ' · ' + t('pos.portionCount', { count: receipt.units.length })}</summary>
      {expanded && (receipt ? groupOrderUnits(receipt.units).map(({ unit, units }) =>
        <div key={unit.id} className="ph-row"><span>{unit.name} × {units.length}</span>{money(cents(unit.price) * units.length)}</div>) : pending)}
    </details>
    {view && <dialog className="pos-result" data-slip="true" ref={dialog} onCancel={() => setView(false)} aria-label={t('pos.receiptTitle')}>
      <div className="slip-wrap">
        <button type="button" className="ghost" onClick={() => setView(false)}>← {t('pos.historyBack')}</button>
        {receipt ? <SalesReceipt receipt={receipt} time={receipt.timeZone
          ? paymentClock(receipt.timeZone).timestamp(receipt.paidAt) : timestamp} /> : pending}
      </div>
    </dialog>}
  </section>
}
