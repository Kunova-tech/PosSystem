import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { IconEye } from '@/components/icons/Icons'
import { SearchField } from '@/components/ui/SearchField'
import { TablePanel } from '@/components/ui/TablePanel'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { TablePagination } from '@/components/ui/TablePagination'
import { useTablePagination } from '@/components/ui/useTablePagination'
import { PosDetailsDialog } from '../components/PosDetailsDialog'
import { PosDirectoryState } from '../components/PosDirectoryState'
import { usePosCatalog } from '../hooks/usePosCatalog'
import { posOwnerKey, type PosCatalogContext } from '../services/posCatalogService'
import { fetchOrderHistory, type SavedOrder } from '../services/orderService'
import { fetchTables, type DiningTable } from '../services/tableService'
import './CategoriesPage.css'
import './OrdersPage.css'

const money = (units: SavedOrder['units']) => `RM ${(units.reduce((sum, unit) => sum + Math.round(unit.price * 100), 0) / 100).toFixed(2)}`

export function OrdersPage() {
  const { catalog, loading, error, retry } = usePosCatalog()
  const { t } = useTranslation()
  if (loading) return <PosDirectoryState message={t('pos.loadingPosCatalog')} />
  if (error) return <PosDirectoryState message={t('pos.couldNotLoadPosCatalog')} error onRetry={retry} />
  if (!catalog) return <p>{t('pos.selectCompanyOrGroup')}</p>
  return <OrderDirectory key={posOwnerKey(catalog) + ':' + catalog.catalogId} catalog={catalog} />
}

function OrderDirectory({ catalog }: { catalog: PosCatalogContext }) {
  const { i18n } = useTranslation()
  const label = (en: string, zh: string) => i18n.language.startsWith('zh') ? zh : en
  const [orders, setOrders] = useState<SavedOrder[]>([])
  const [tables, setTables] = useState<DiningTable[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<SavedOrder | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setFailed(false)
    Promise.all([fetchOrderHistory(catalog, controller.signal), fetchTables(catalog, controller.signal)])
      .then(([rows, tableRows]) => {
        if (controller.signal.aborted) return
        setOrders([...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.number.localeCompare(a.number)))
        setTables(tableRows)
      }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [catalog, revision])
  function tableName(id: number) { return tables.find(table => table.id === id)?.name ?? `#${id}` }
  function tableNames(order: SavedOrder) { return [...new Set(order.units.map(unit => tableName(unit.tableId)))].join(', ') }
  function status(value: string) {
    return value === 'UNPAID' ? label('Unpaid', '未付款') : value === 'PAID' ? label('Paid', '已付款') : label('Voided', '已作废')
  }
  function orderStatus(order: SavedOrder) { return [...new Set(order.units.map(unit => status(unit.paymentStatus)))].join(' / ') }
  const term = query.trim().toLowerCase()
  const visible = orders.filter(order => `${order.number} ${tableNames(order)} ${order.note} ${orderStatus(order)} ${order.units.map(unit => unit.name).join(' ')}`.toLowerCase().includes(term))
  const pages = useTablePagination(visible, loading, query)
  const date = (value: string) => new Date(value).toLocaleString(i18n.resolvedLanguage)
  return <main className="pos-categories pos-orders">
    <TablePanel className="pos-categories__panel" inert={!!selected}>
      <TableToolbar search={<SearchField aria-label={label('Search orders', '搜索订单')} placeholder={label('Order number, table or item…', '搜索订单号、桌台或菜品…')} value={query} onChange={event => setQuery(event.target.value)} />}
        actions={<Button disabled={loading} onClick={() => setRevision(value => value + 1)}>{label('Refresh', '刷新')}</Button>} />
      {loading ? <PosDirectoryState message={label('Loading orders…', '正在加载订单…')} />
        : failed ? <PosDirectoryState message={label('Could not load orders.', '无法加载订单。')} error onRetry={() => setRevision(value => value + 1)} />
        : <div ref={pages.tableRef} className="pos-categories__table-wrap"><table className="pos-categories__table"><thead><tr>
          {[label('Order', '订单号'), label('Table', '桌台'), label('Placed at', '下单时间'), label('Portions', '份数'), label('Amount', '金额'), label('Status', '状态'), label('Details', '明细')].map(heading => <th key={heading}>{heading}</th>)}
        </tr></thead><tbody>{pages.rows.map(order => <tr key={order.id}>
          <td><strong>#{order.number}</strong></td><td>{tableNames(order)}</td><td>{date(order.createdAt)}</td>
          <td>{order.units.filter(unit => unit.paymentStatus !== 'VOIDED').length}</td><td>{money(order.units.filter(unit => unit.paymentStatus !== 'VOIDED'))}</td><td>{orderStatus(order)}</td>
          <td><Button variant="secondary" size="icon" aria-label={`${label('View order', '查看订单')} #${order.number}`} title={label('View order', '查看订单')} onClick={() => setSelected(order)}><IconEye /></Button></td>
        </tr>)}</tbody></table>{!visible.length && <div className="pos-categories__empty">{label('No orders found.', '暂无符合条件的订单。')}</div>}</div>}
      <div className="pos-pagination"><TablePagination id="pos-orders-pagination" {...pages.pagination} pagesLabel={label('Orders', '订单')} menuPortal /></div>
    </TablePanel>
    {selected && <PosDetailsDialog className="pos-order-chit-dialog" title={label('Order chit', '订单小票')} onClose={() => setSelected(null)} fields={[]}>
      <article className="pos-order-chit" aria-label={`${label('Order chit', '订单小票')} #${selected.number}`}>
        <header className="pos-order-chit__heading"><h3>{label('ORDER CHIT', '订单小票')}</h3><strong>{label('Table', '桌台')}: {tableNames(selected) || tableName(selected.originalTableId)}</strong></header>
        <dl className="pos-order-chit__meta">
          <div><dt>{label('Order', '订单号')}</dt><dd>#{selected.number}</dd></div>
          <div><dt>{label('Placed at', '下单时间')}</dt><dd>{date(selected.createdAt)}</dd></div>
          <div><dt>{label('Status', '状态')}</dt><dd>{orderStatus(selected)}</dd></div>
        </dl>
        <table className="pos-order-chit__items"><thead><tr><th>{label('Qty', '数量')}</th><th>{label('Item', '菜品')}</th><th>{label('Amount', '金额')}</th></tr></thead>
          <tbody>{selected.units.map(unit => <tr key={unit.id} data-voided={unit.paymentStatus === 'VOIDED'}>
            <td>1</td><td><strong className="pos-order-chit__item-name">{unit.name}</strong>
              {unit.options.map(option => <small key={`${option.classId}:${option.optionId}`}>+ {option.className}: {option.name}</small>)}
              {unit.remark && <small className="pos-order-chit__remark">{label('Remark', '备注')}: {unit.remark}</small>}
              <small>#{unit.number} · {tableName(unit.tableId)} · {status(unit.paymentStatus)}</small>
            </td><td>{(Math.round(unit.price * 100) / 100).toFixed(2)}</td>
          </tr>)}</tbody>
        </table>
        {selected.note && <div className="pos-order-chit__note"><strong>{label('Kitchen note', '厨房备注')}</strong><p>{selected.note}</p></div>}
        <footer className="pos-order-chit__totals">
          <div><span>{label('Portions (excluding voids)', '份数（不含作废）')}</span><strong>{selected.units.filter(unit => unit.paymentStatus !== 'VOIDED').length}</strong></div>
          <div className="pos-order-chit__total"><span>{label('Total', '总额')}</span><strong>{money(selected.units.filter(unit => unit.paymentStatus !== 'VOIDED'))}</strong></div>
          <p>{label('Order chit · Not a payment receipt', '订单小票 · 非付款凭证')}</p>
        </footer>
      </article>
    </PosDetailsDialog>}
  </main>
}
