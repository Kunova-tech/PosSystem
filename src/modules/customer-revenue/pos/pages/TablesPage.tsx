import { PosDirectoryState } from '../components/PosDirectoryState'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/TextField'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PosDetailsDialog } from '../components/PosDetailsDialog'
import { usePosCatalog } from '../hooks/usePosCatalog'
import { posOwnerKey, type PosCatalogContext } from '../services/posCatalogService'
import { fetchTables, saveTable, deleteTable, type DiningTable, type TableDraft } from '../services/tableService'
import { TablePagination } from '@/components/ui/TablePagination'
import { useTablePagination } from '@/components/ui/useTablePagination'
import { SelectField } from '@/components/ui/SelectField'
import { TablePanel } from '@/components/ui/TablePanel'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { SearchField } from '@/components/ui/SearchField'
import { IconPlus, IconEye, IconPencil, IconTrash } from '@/components/icons/Icons'
import { IconButton } from '@/components/ui/IconButton'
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
  const [rows, setRows] = useState<DiningTable[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<DiningTable | null>(null)
  const [open, setOpen] = useState(false)
  const [viewing, setViewing] = useState<DiningTable | null>(null)
  const [deleting, setDeleting] = useState<DiningTable | null>(null)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const [draft, setDraft] = useState<TableDraft>({ name: '', seats: 4, status: 'ACTIVE' })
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
    setEditing(row ?? null)
    setDraft(row ? { name: row.name, seats: row.seats, status: row.status } : { name: '', seats: 4, status: 'ACTIVE' })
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
    } catch { if (mounted.current) setFormError(t('pos.tableSaveFailed')) }
    finally { if (mounted.current) setBusy(false) }
  }
  async function remove() {
    if (!deleting || busy) return
    setBusy(true)
    setFormError('')
    try {
      await deleteTable(catalog, deleting.id)
      if (!mounted.current) return
      setRows(current => current.filter(row => row.id !== deleting.id))
      setDeleting(null)
    } catch { if (mounted.current) setFormError(t('pos.tableDeleteFailed')) }
    finally { if (mounted.current) setBusy(false) }
  }
  const visible = rows.filter(row => row.name.toLowerCase().includes(query.trim().toLowerCase()))
  const pages = useTablePagination(visible, loading, query)
  if (loading) return <main className="pos-tables pos-categories"><PosDirectoryState message={t('pos.loadingTables')} /></main>
  if (error) return <main className="pos-tables pos-categories"><PosDirectoryState message={error} error onRetry={() => setReload(value => value + 1)} /></main>
  return <main className="pos-tables pos-categories">
    <TablePanel className="pos-categories__panel" inert={open || !!viewing || !!deleting}>
      <TableToolbar search={<SearchField aria-label={t('pos.searchTables')} placeholder={t('pos.searchTables')} value={query} onChange={event => setQuery(event.target.value)} />}
        actions={<Button disabled={loading || !!error} onClick={() => edit()}><IconPlus />{t('pos.addTable')}</Button>} />
      <div ref={pages.tableRef} className="pos-categories__table-wrap"><table className="pos-categories__table pos-tables__table"><thead><tr><th>{t('pos.tableName')}</th><th>{t('pos.seats')}</th><th>{t('pos.status')}</th><th>{t('pos.actions')}</th></tr></thead>
        <tbody>{pages.rows.map(row => <tr key={row.id}><td><strong>{row.name}</strong></td><td>{row.seats}</td><td><span className={`pos-categories__status ${row.status === 'ACTIVE' ? 'is-active' : 'is-inactive'}`}>{t(row.status === 'ACTIVE' ? 'pos.active' : 'pos.inactive')}</span></td><td><div className="pos-tables__actions"><IconButton variant="ghost" label={t('pos.viewTable')} onClick={() => setViewing(row)}><IconEye /></IconButton><IconButton variant="ghost" label={t('pos.editTable')} onClick={() => edit(row)}><IconPencil /></IconButton><IconButton variant="ghost" label={t('pos.deleteTable')} onClick={() => { setFormError(''); setDeleting(row) }}><IconTrash /></IconButton></div></td></tr>)}</tbody></table>{!visible.length && <p>{t(rows.length ? 'pos.noTablesFound' : 'pos.noTablesYet')}</p>}</div>
      <div className="pos-pagination"><TablePagination id="pos-tables-pagination" {...pages.pagination} pagesLabel={t('pos.tables')} menuPortal /></div>
    </TablePanel>
    {viewing && <PosDetailsDialog title={t('pos.viewTable')} onClose={() => setViewing(null)} fields={[{ label: t('pos.tableName'), value: viewing.name }, { label: t('pos.seats'), value: viewing.seats }, { label: t('pos.status'), value: t(viewing.status === 'ACTIVE' ? 'pos.active' : 'pos.inactive') }]} />}
    {open && <PosDetailsDialog title={t(editing ? 'pos.editTable' : 'pos.addTable')} onClose={() => { if (!busy) setOpen(false) }} fields={[]}>
      <form className="pos-tables__form" onSubmit={save}>
        <label>{t('pos.tableName')}<TextField autoFocus required maxLength={80} disabled={busy} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        <label>{t('pos.seats')}<TextField required type="number" min={1} max={100} disabled={busy} value={draft.seats} onChange={event => setDraft({ ...draft, seats: Number(event.target.value) })} /></label>
        <div><SelectField id="pos-table-status" label={t('pos.status')} disabled={busy} value={draft.status} onChange={value => setDraft({ ...draft, status: value as TableDraft['status'] })} options={[{ value: 'ACTIVE', label: t('pos.active') }, { value: 'INACTIVE', label: t('pos.inactive') }]} /></div>
        {formError && <p role="alert">{formError}</p>}<Button type="submit" disabled={busy || !draft.name.trim()}>{t(busy ? 'pos.saving' : 'pos.saveTable')}</Button>
      </form>
    </PosDetailsDialog>}
    <ConfirmDialog open={!!deleting} title={t('pos.deleteTable')} description={t('pos.confirmDeleteTable', { name: deleting?.name })} error={formError} busy={busy} onConfirm={remove} onCancel={() => { if (!busy) setDeleting(null) }} />
  </main>
}
