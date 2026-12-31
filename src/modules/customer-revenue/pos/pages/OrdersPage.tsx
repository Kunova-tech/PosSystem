import { DateRangeField } from '@/components/ui/DateRangeField'
import { presetRange } from '@/components/ui/dateRange'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DataTable } from '@/components/ui/DataTable'
import { Button } from '@/components/ui/Button'
import { ColumnFilter } from '@/components/ui/ColumnFilter'
import { IconEye } from '@/components/icons/Icons'
import { SearchField } from '@/components/ui/SearchField'
import { TablePanel } from '@/components/ui/TablePanel'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { TablePagination } from '@/components/ui/TablePagination'
import { useTablePagination } from '@/components/ui/useTablePagination'
import { PosDetailsDialog } from '../components/PosDetailsDialog'
import { PosDirectoryState } from '../components/PosDirectoryState'
import { usePosCatalog } from '../hooks/usePosCatalog'
import { posOwnerKey, posOwnerPath, type PosCatalogContext } from '../services/posCatalogService'
import { subscribeOrderUpdates } from '../services/orderLive'
import { fetchOrderHistory, type SavedOrder } from '../services/orderService'
import { filterOrderHistory, groupOrderUnits, type OrderStatusFilter } from '../services/orderHistory'
import { fetchTables, type DiningTable } from '../services/tableService'
import './CategoriesPage.css'
import './PosDirectory.css'
import './OrdersPage.css'

const money = (units: SavedOrder['units']) => `RM ${(units.reduce((sum, unit) => sum + Math.round(unit.price * 100), 0) / 100).toFixed(2)}`

export function OrdersPage({ voided = false }: { voided?: boolean }) {
  const { catalog, loading, error, retry } = usePosCatalog()
  const { t } = useTranslation()
  if (loading) return <PosDirectoryState message={t('pos.loadingPosCatalog')} />
  if (error) return <PosDirectoryState message={t('pos.couldNotLoadPosCatalog')} error onRetry={retry} />
  if (!catalog) return <p>{t('pos.selectCompanyOrGroup')}</p>
  return <OrderDirectory key={posOwnerKey(catalog) + ':' + catalog.catalogId + ':' + voided} catalog={catalog} voided={voided} />
}

function OrderDirectory({ catalog, voided }: { catalog: PosCatalogContext; voided: boolean }) {
  const { i18n } = useTranslation()
  const label = (en: string, zh: string) => i18n.language.startsWith('zh') ? zh : en
  const [orders, setOrders] = useState<SavedOrder[]>([])
  const [tables, setTables] = useState<DiningTable[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const loaded = useRef(false)
  const [query, setQuery] = useState('')
  const [dateRange, setDateRange] = useState(() => presetRange('today', new Date(), 'Asia/Kuala_Lumpur'))
  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>('NON_VOIDED')
  const [selection, setSelection] = useState<{ orderId: string; voidsOnly?: boolean; unitId?: string } | null>(null)
  useEffect(() => {
    let controller: AbortController | undefined
    let refresh: ReturnType<typeof setTimeout> | undefined
    let refreshPending = false

    function scheduleRefresh() {
      if (controller) {
        refreshPending = true
        return
      }
      clearTimeout(refresh)
      refresh = setTimeout(fetchLatest, 150)
    }

    function fetchLatest() {
      const request = new AbortController()
      controller = request
      Promise.allSettled([fetchOrderHistory(catalog, request.signal), fetchTables(catalog, request.signal)])
        .then(([history, tableList]) => {
          if (request.signal.aborted) return
          if (history.status === 'rejected' || tableList.status === 'rejected') {
            if (!loaded.current) setFailed(true)
            refresh = setTimeout(fetchLatest, 5000)
            return
          }
          const rows = history.value
          setOrders([...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.number.localeCompare(a.number)))
          setTables(tableList.value)
          loaded.current = true
          setFailed(false)
        })
        .finally(() => {
          if (request.signal.aborted) return
          controller = undefined
          setLoading(false)
          if (refreshPending) {
            refreshPending = false
            scheduleRefresh()
          }
        })
    }

    if (!loaded.current) setLoading(true)
    setFailed(false)
    fetchLatest()
    const stop = subscribeOrderUpdates(posOwnerPath(catalog) + '/orders/live', scheduleRefresh, () => {}, ['orders.changed', 'tables.changed'])
    return () => { stop(); controller?.abort(); clearTimeout(refresh) }
  }, [catalog, revision])
  function tableName(id: number) { return tables.find(table => table.id === id)?.name ?? `#${id}` }
  function tableNames(order: SavedOrder) { return [...new Set(order.units.map(unit => tableName(unit.tableId)))].join(', ') }
  function status(value: string) {
    return value === 'UNPAID' ? label('Unpaid', '未付款') : value === 'PAID' ? label('Paid', '已付款') : label('Voided', '已作废')
  }
  function orderStatus(order: SavedOrder) { return [...new Set(order.units.map(unit => status(unit.paymentStatus)))].join(' / ') }
  function voidReasons(order: SavedOrder) { return [...new Set(order.units.filter(unit => unit.paymentStatus === 'VOIDED').map(unit => unit.voidReason?.trim()).filter(Boolean))].join(' / ') || '—' }
  const voidedByOrder = new Map(orders.map(order => [order.id, order.units.filter(unit => unit.paymentStatus === 'VOIDED')]))
  const selectedOrder = orders.find(order => order.id === selection?.orderId)
  const selected = selectedOrder && (selection?.voidsOnly
    ? { ...selectedOrder, units: selectedOrder.units.filter(unit => unit.paymentStatus === 'VOIDED' && (!selection.unitId || unit.id === selection.unitId)) }
    : filterOrderHistory([selectedOrder], 'all')[0])
  const viewingVoids = !!selection?.voidsOnly || (!!selected?.units.length && selected.units.every(unit => unit.paymentStatus === 'VOIDED'))
  const selectedUnits = selected?.units.filter(unit => viewingVoids || unit.paymentStatus !== 'VOIDED') ?? []
  const term = query.trim().toLowerCase()
  // Pagination measures rows when this array changes. Keep it stable while
  // pagination updates, so fitting can converge.
  const visible = useMemo(() => {
    const entries = voided
      ? orders.flatMap(order => order.units.filter(unit => unit.paymentStatus === 'VOIDED').map(unit => ({ ...order, units: [unit] })))
      : filterOrderHistory(orders, statusFilter)
    return entries.filter(order => {
      const day = order.createdAt.slice(0, 10)
      return (!dateRange.from || day >= dateRange.from) && (!dateRange.to || day <= dateRange.to)
    }).filter(order => `${order.number} ${tableNames(order)} ${order.note} ${orderStatus(order)} ${voidReasons(order)} ${order.units.map(unit => unit.name).join(' ')}`.toLowerCase().includes(term))
  }, [orders, voided, statusFilter, term, tables, i18n.language, dateRange.from, dateRange.to])
  const pages = useTablePagination(visible, loading, query + ':' + statusFilter + ':' + dateRange.from + ':' + dateRange.to)
  const date = (value: string) => new Date(value).toLocaleString(i18n.resolvedLanguage)
  return <main className="pos-categories pos-orders">
    <TablePanel className="pos-categories__panel" inert={!!selected}>
      <TableToolbar actions={<div className="pos-orders__date-filter"><label htmlFor="pos-order-date-range">{label('Date range', '日期范围')}</label><DateRangeField id="pos-order-date-range" label={label('Order date', '下单日期')} timeZone="Asia/Kuala_Lumpur" value={dateRange} onChange={setDateRange} /></div>} search={<SearchField aria-label={label('Search orders', '搜索订单')} placeholder={label('Order number, table or item…', '搜索订单号、桌台或菜品…')} value={query} onChange={event => setQuery(event.target.value)} />} />
      {loading ? <PosDirectoryState message={label('Loading orders…', '正在加载订单…')} />
        : failed ? <PosDirectoryState message={label('Could not load orders.', '无法加载订单。')} error onRetry={() => setRevision(value => value + 1)} />
        : <DataTable scrollRef={pages.tableRef} className="pos-categories__table-wrap" tableClassName="pos-categories__table" ariaLabel={voided ? label('Voided Items', '已作废菜品') : label('Orders', '订单')} afterTable={!visible.length && <div className="pos-categories__empty">{label('No orders found.', '暂无符合条件的订单。')}</div>}><thead><tr>
          {[
            { key: 'order', title: label('Order', '订单号') },
            ...(voided ? [{ key: 'item', title: label('Item', '菜品') }] : []),
            { key: 'table', title: label('Table', '桌台') },
            { key: 'placed-at', title: label('Placed at', '下单时间') },
            { key: 'portions', title: label('Portions', '份数') },
            { key: 'amount', title: label('Amount', '金额') },
          ].map(heading => <th key={heading.key} data-column={heading.key}>{heading.title}</th>)}
          <th scope="col"><span className="ui-column-heading">{label('Status', '状态')}{!voided && <ColumnFilter id="pos-order-status-filter" label={label('Status', '状态')} value={statusFilter} onChange={value => setStatusFilter(value as OrderStatusFilter)} options={[
            { value: 'all', label: label('All', '全部') },
            { value: 'NON_VOIDED', label: label('All except fully voided', '全部（不含整单作废）') },
            { value: 'UNPAID', label: label('Unpaid', '未付款') },
            { value: 'PAID', label: label('Paid', '已付款') },
            { value: 'VOIDED', label: label('Voided', '已作废') },
          ]} />}</span></th>
          {voided && <th scope="col">{label('Voided reason', '作废原因')}</th>}
          <th scope="col" data-column="details">{label('Actions', '操作')}</th>
        </tr></thead><tbody>{pages.rows.map(order => <tr key={voided ? order.units[0].id : order.id}>
          {voided ? <><td><strong>#{order.number}</strong></td><td><strong>{order.units[0].name}</strong><small className="pos-orders__unit-number">#{order.units[0].number}</small></td></> : <td><strong>#{order.number}</strong>
            {!!voidedByOrder.get(order.id)?.length && <button type="button" className="pos-orders__void-badge"
              aria-label={label(`View ${voidedByOrder.get(order.id)!.length} voided items for order #${order.number}`, `查看订单 #${order.number} 的 ${voidedByOrder.get(order.id)!.length} 项作废记录`)}
              onClick={() => setSelection({ orderId: order.id, voidsOnly: true })}>
              {label(`${voidedByOrder.get(order.id)!.length} item(s) voided`, `已作废 ${voidedByOrder.get(order.id)!.length} 项`)}
            </button>}
          </td>}
          <td data-column="table">{tableNames(order)}</td><td>{date(order.createdAt)}</td>
          <td data-column="portions">{voided ? order.units.length : order.units.filter(unit => unit.paymentStatus !== 'VOIDED').length}</td><td>{money(voided ? order.units : order.units.filter(unit => unit.paymentStatus !== 'VOIDED'))}</td><td>{orderStatus(order)}</td>
          {voided && <td className="pos-orders__void-reason">{voidReasons(order)}</td>}
          <td data-column="details"><div className="pos-orders__actions"><Button variant="secondary" size="icon" aria-label={`${label('View order', '查看订单')} #${order.number}`} title={label('View order', '查看订单')} onClick={() => setSelection(voided ? { orderId: order.id, voidsOnly: true, unitId: order.units[0].id } : { orderId: order.id })}><IconEye /></Button></div></td>
        </tr>)}</tbody></DataTable>}
      <div className="pos-pagination"><TablePagination id="pos-orders-pagination" {...pages.pagination} pagesLabel={voided ? label('Voided Items', '已作废菜品') : label('Orders', '订单')} menuPortal /></div>
    </TablePanel>
    {selected && <PosDetailsDialog className="pos-void-details-dialog" title={viewingVoids ? label('Voided items', '作废菜品记录') : label('Order details', '订单明细')} onClose={() => setSelection(null)} fields={[
      { label: label('Order', '订单号'), value: `#${selected.number}` },
      { label: label('Table', '桌台'), value: tableNames(selected) || tableName(selected.originalTableId) },
      { label: label('Placed at', '下单时间'), value: date(selected.createdAt) },
      { label: label('Status', '状态'), value: orderStatus(selected) },
      { label: viewingVoids ? label('Voided portions', '作废份数') : label('Portions', '份数'), value: selectedUnits.length },
      ...(!viewingVoids ? [{ label: label('Total', '总额'), value: money(selectedUnits) }] : []),
      ...(selected.note ? [{ label: label('Kitchen note', '厨房备注'), value: selected.note, wide: true }] : []),
    ]}>
      <ul className="pos-void-details__items">{groupOrderUnits(selected.units).map(({ unit, units }) => <li key={unit.id}>
        <div className="pos-void-details__item-heading"><strong>{unit.name} × {units.length}</strong>
          {unit.paymentStatus === 'VOIDED' ? <div className="pos-void-details__reason"><strong>{label('Voided reason', '作废原因')}</strong><span>{unit.voidReason?.trim() || '—'}</span></div> : <strong>{money(units)}</strong>}
        </div>
        {unit.options.map(option => <small key={`${option.classId}:${option.optionId}`}>{option.className}: {option.name}</small>)}
        {unit.remark && <p>{label('Remark', '备注')}: {unit.remark}</p>}
      </li>)}</ul>
    </PosDetailsDialog>}
  </main>
}
