import { StatusButton } from '@/components/ui/StatusButton'
import { ApiError } from '@/services/httpClient'
import { ColumnFilter } from '@/components/ui/ColumnFilter'
import { PosDirectoryState } from '../components/PosDirectoryState'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/TextField'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PosDetailsDialog } from '../components/PosDetailsDialog'
import { usePosCatalog } from '../hooks/usePosCatalog'
import { useTableSize, tableSizeOptions } from '../hooks/useTableSize'
import { posOwnerKey, type PosCatalogContext } from '../services/posCatalogService'
import { fetchTables, saveTable, deleteTable, type DiningTable, type TableDraft } from '../services/tableService'
import { TablePagination } from '@/components/ui/TablePagination'
import { useTablePagination } from '@/components/ui/useTablePagination'
import { SelectField } from '@/components/ui/SelectField'
import { TablePanel } from '@/components/ui/TablePanel'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { SearchField } from '@/components/ui/SearchField'
import { IconPlus, IconEye, IconPencil, IconTrash } from '@/components/icons/Icons'
import './CategoriesPage.css'
import './PosDirectory.css'
import './TablesPage.css'

export function TablesPage() {
  const { t } = useTranslation()
  const { catalog, loading, error, retry } = usePosCatalog()
  if (loading) return <main className="pos-tables pos-categories" role="status">{t('pos.loadingPosCatalog')}</main>
  if (error) return <main className="pos-tables pos-categories"><p role="alert">{t('pos.couldNotLoadPosCatalog')}</p><Button onClick={retry}>{t('pos.retry')}</Button></main>
  if (!catalog) return <main className="pos-tables pos-categories">{t('pos.selectCompanyOrGroup')}</main>
  return <TableDirectory key={posOwnerKey(catalog) + ":" + catalog.catalogId} catalog={catalog} />
}

function TableDirectory({ catalog }: { catalog: PosCatalogContext }) {
  const { t } = useTranslation()
  const tableSize = useTableSize(catalog)
  const [rows, setRows] = useState<DiningTable[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [statusFilter, setStatusFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<DiningTable | null>(null)
  const [open, setOpen] = useState(false)
  const [viewing, setViewing] = useState<DiningTable | null>(null)
  const [deleting, setDeleting] = useState<DiningTable | null>(null)
  const [busy, setBusy] = useState(false)
  const statusWriteBusy = useRef(false)
  const [updatingId, setUpdatingId] = useState<number | null>(null)
  const [statusError, setStatusError] = useState('')
  const [formError, setFormError] = useState('')
  const [draft, setDraft] = useState<TableDraft>({ name: '', seats: 4, shape: 'SQUARE', status: 'ACTIVE' })
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    fetchTables(catalog, controller.signal).then(value => { if (!controller.signal.aborted) setRows(value) })
      .catch(() => { if (!controller.signal.aborted) setError(t('pos.tablesLoadFailed')) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [catalog, reload, t])
  function edit(row?: DiningTable) {
    if (row && row.status !== 'ACTIVE') return
    setEditing(row ?? null)
    setDraft(row ? { name: row.name, seats: row.seats, shape: row.shape ?? 'SQUARE', status: row.status } : { name: '', seats: 4, shape: 'SQUARE', status: 'ACTIVE' })
    setFormError('')
    setOpen(true)
  }
  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setFormError('')
    try {
      const saved = await saveTable(catalog, { ...draft, name: draft.name.trim() }, editing?.id)
      if (!mounted.current) return
      setRows(current => [...current.filter(row => row.id !== saved.id), saved].sort((a,b) => a.id-b.id))
      setOpen(false)
    } catch (failure) {
      if (mounted.current) setFormError(t(failure instanceof ApiError && failure.message === 'TABLE_NAME_IN_USE' ? 'pos.tableNameInUse' : 'pos.tableSaveFailed'))
    }
    finally { if (mounted.current) setBusy(false) }
  }
  async function toggleStatus(row: DiningTable) {
    if (statusWriteBusy.current || busy) return
    statusWriteBusy.current = true
    setUpdatingId(row.id)
    setStatusError('')
    try {
      const saved = await saveTable(catalog, {
        name: row.name, seats: row.seats,
        shape: row.shape ?? 'SQUARE',
        status: row.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
      }, row.id)
      if (mounted.current) setRows(current => current.map(item => item.id === saved.id ? saved : item))
    } catch (failure) {
      if (mounted.current) {
        const key = failure instanceof ApiError && failure.message === 'TABLE_HAS_UNPAID_ORDERS'
          ? 'pos.tableHasUnpaidOrders' : 'pos.tableStatusUpdateFailed'
        setStatusError(t(key, { name: row.name }))
      }
    } finally {
      statusWriteBusy.current = false
      if (mounted.current) setUpdatingId(null)
    }
  }

  async function remove() {
    if (!deleting || busy || deleting.status !== 'INACTIVE') return
    setBusy(true)
    setFormError('')
    try {
      await deleteTable(catalog, deleting.id)
      if (!mounted.current) return
      setRows(current => current.filter(row => row.id !== deleting.id))
      setDeleting(null)
    } catch (failure) {
      if (mounted.current) {
        const code = failure instanceof ApiError ? failure.message : undefined
        const key = code === 'TABLE_HAS_TRANSACTION_HISTORY' ? 'pos.tableHasTransactionHistory'
          : code === 'TABLE_DELETE_REQUIRES_INACTIVE' ? 'pos.tableDeleteRequiresInactive' : 'pos.tableDeleteFailed'
        setFormError(t(key, { name: deleting.name }))
      }
    }
    finally { if (mounted.current) setBusy(false) }
  }
  const visible = rows.filter(row => row.name.toLowerCase().includes(query.trim().toLowerCase()) && (statusFilter === 'all' || row.status === statusFilter))
  const pages = useTablePagination(visible, loading, query + statusFilter)
  if (loading) return <main className="pos-tables pos-categories"><PosDirectoryState message={t('pos.loadingTables')} /></main>
  if (error) return <main className="pos-tables pos-categories"><PosDirectoryState message={error} error onRetry={() => setReload(value => value + 1)} /></main>
  return <main className="pos-tables pos-categories">
    <TablePanel className="pos-categories__panel" inert={open || !!viewing || !!deleting}>
      <TableToolbar search={<SearchField aria-label={t('pos.searchTables')} placeholder={t('pos.searchTables')} value={query} onChange={event => setQuery(event.target.value)} />}
        actions={<><label className="pos-tables__size">{t('pos.tableDisplaySize')} <select value={tableSize.percent} onChange={event => tableSize.change(Number(event.target.value))}>{tableSizeOptions.map(value => <option key={value} value={value}>{value}%</option>)}</select></label><Button disabled={loading || !!error || updatingId !== null} onClick={() => edit()}><IconPlus />{t('pos.addTable')}</Button></>} />
      {tableSize.saveFailed && <p role="alert">{t('pos.tableSizeSaveFailed')}</p>}
      {statusError && <div className="pos-categories__drag-error" role="alert">{statusError}</div>}
      <div ref={pages.tableRef} className="pos-categories__table-wrap"><table className="pos-categories__table pos-tables__table"><thead><tr><th>{t('pos.tableName')}</th><th>{t('pos.seats')}</th><th>{t('pos.tableShape')}</th><th scope="col"><span className="ui-column-heading">{t('pos.status')}<ColumnFilter id="pos-table-status-filter" label={t('pos.status')} value={statusFilter} onChange={setStatusFilter} options={[{ value: 'all', label: t('pos.allStatuses') }, { value: 'ACTIVE', label: t('pos.active') }, { value: 'INACTIVE', label: t('pos.inactive') }]} /></span></th><th scope="col"><span className="sr-only">{t('pos.actions')}</span></th></tr></thead>
        <tbody>{pages.rows.map(row => <tr key={row.id}><td><strong>{row.name}</strong></td><td>{row.seats}</td><td>{t(row.shape === 'ROUND' ? 'pos.roundTable' : 'pos.squareTable')}</td><td><StatusButton active={row.status === 'ACTIVE'} role="switch" aria-label={t('pos.nameActive', { name: row.name })} aria-checked={row.status === 'ACTIVE'} aria-busy={updatingId === row.id} disabled={updatingId !== null || busy} onClick={() => void toggleStatus(row)}>
              {updatingId === row.id && <span className="pos-categories__status-progress" aria-hidden="true" />}
              {t(row.status === 'ACTIVE' ? 'pos.active' : 'pos.inactive')}
            </StatusButton></td><td><div className="pos-categories__actions">
              {row.status === 'INACTIVE' ? <button type="button" className="pos-categories__action--danger" disabled={busy || updatingId !== null} aria-label={t('pos.deleteTable')} title={t('pos.deleteTable')} onClick={() => { setFormError(''); setDeleting(row) }}><IconTrash /></button> : <>
                <button type="button" disabled={busy || updatingId !== null} aria-label={t('pos.viewTable')} title={t('pos.viewTable')} onClick={() => setViewing(row)}><IconEye /></button>
                <button type="button" disabled={busy || updatingId !== null} aria-label={t('pos.editTable')} title={t('pos.editTable')} onClick={() => edit(row)}><IconPencil /></button>
              </>}
            </div></td></tr>)}</tbody></table>{!visible.length && <div className="pos-categories__empty"><strong>{t(rows.length ? 'pos.noTablesFound' : 'pos.noTablesYet')}</strong><p>{t(rows.length ? 'pos.tryAnotherSearchOrChangeTheStatusFilter' : 'pos.addFirstTable')}</p></div>}</div>
      <div className="pos-pagination"><TablePagination id="pos-tables-pagination" {...pages.pagination} pagesLabel={t('pos.tables')} menuPortal /></div>
    </TablePanel>
    {viewing && <PosDetailsDialog title={t('pos.viewTable')} onClose={() => setViewing(null)} fields={[{ label: t('pos.tableName'), value: viewing.name }, { label: t('pos.seats'), value: viewing.seats }, { label: t('pos.tableShape'), value: t(viewing.shape === 'ROUND' ? 'pos.roundTable' : 'pos.squareTable') }, { label: t('pos.status'), value: t(viewing.status === 'ACTIVE' ? 'pos.active' : 'pos.inactive') }]} />}
    {open && <PosDetailsDialog title={t(editing ? 'pos.editTable' : 'pos.addTable')} onClose={() => { if (!busy) setOpen(false) }} fields={[]}
      footer={<>
        <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>{t('pos.cancel')}</Button>
        <Button type="submit" form="pos-table-form" disabled={busy || !draft.name.trim()}>{t(busy ? 'pos.saving' : 'pos.saveTable')}</Button>
      </>}>
      <form id="pos-table-form" className="pos-tables__form" onSubmit={save}>
        <label>{t('pos.tableName')}<TextField autoFocus required maxLength={80} disabled={busy} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        <label>{t('pos.seats')}<TextField required type="number" min={1} max={100} disabled={busy} value={draft.seats} onChange={event => setDraft({ ...draft, seats: Number(event.target.value) })} /></label>
        <div><SelectField id="pos-table-shape" label={t('pos.tableShape')} disabled={busy} value={draft.shape} onChange={value => setDraft({ ...draft, shape: value as TableDraft['shape'] })} options={[{ value: 'SQUARE', label: t('pos.squareTable') }, { value: 'ROUND', label: t('pos.roundTable') }]} /></div>
        <div><SelectField id="pos-table-status" label={t('pos.status')} disabled={busy} value={draft.status} onChange={value => setDraft({ ...draft, status: value as TableDraft['status'] })} options={[{ value: 'ACTIVE', label: t('pos.active') }, { value: 'INACTIVE', label: t('pos.inactive') }]} /></div>
        {formError && <p role="alert">{formError}</p>}
      </form>
    </PosDetailsDialog>}
    <ConfirmDialog open={!!deleting} title={t('pos.deleteTable')} description={t('pos.confirmDeleteTable', { name: deleting?.name })} error={formError} busy={busy} onConfirm={remove} onCancel={() => { if (!busy) setDeleting(null) }} />
  </main>
}
