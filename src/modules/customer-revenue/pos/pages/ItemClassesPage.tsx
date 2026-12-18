import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { IconEye, IconPencil, IconPlus, IconTrash } from '@/components/icons/Icons'
import { Button } from '@/components/ui/Button'
import { ColumnFilter } from '@/components/ui/ColumnFilter'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { SearchField } from '@/components/ui/SearchField'
import { TablePagination } from '@/components/ui/TablePagination'
import { TablePanel } from '@/components/ui/TablePanel'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { useTablePagination } from '@/components/ui/useTablePagination'
import { ItemClassDialog } from '../components/ItemClassDialog'
import { PosDirectoryState } from '../components/PosDirectoryState'
import { usePosCatalog } from '../hooks/usePosCatalog'
import { posOwnerKey, type PosCatalogContext } from '../services/posCatalogService'
import { classStatusRequest } from '../services/itemClassForm'
import { deleteItemClass, fetchItemClass, fetchItemClasses, saveItemClass, type ClassDetail, type ItemClass } from '../services/itemClassService'
import './CategoriesPage.css'
import './PosDirectory.css'
import './ItemClassesPage.css'

export function ItemClassesPage() {
  const { t } = useTranslation()
  const { catalog, loading, error, retry } = usePosCatalog()
  if (!catalog) return <main className="pos-categories">
    <PosDirectoryState message={t(loading ? 'pos.loadingPosCatalog' : error ? 'pos.couldNotLoadPosCatalog' : 'pos.selectCompanyOrGroup')}
      error={!!error} onRetry={error ? retry : undefined} />
  </main>
  return <ClassDirectory key={posOwnerKey(catalog) + ':' + catalog.catalogId} catalog={catalog} />
}

function ClassDirectory({ catalog }: { catalog: PosCatalogContext }) {
  const { t } = useTranslation()
  const [rows, setRows] = useState<ItemClass[]>([])
  const [query, setQuery] = useState('')
  const [type, setType] = useState('all')
  const [status, setStatus] = useState('all')
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState<{ detail?: ClassDetail; viewing: boolean } | null>(null)
  const [deleting, setDeleting] = useState<ItemClass | null>(null)
  const pending = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setFailed(false)
    setError('')
    fetchItemClasses(catalog, controller.signal)
      .then(data => { if (!controller.signal.aborted) setRows(data) })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => { controller.abort(); pending.current?.abort() }
  }, [catalog, reload])

  function saved(row: ClassDetail) {
    setDialog(null)
    setRows(current => [...current.filter(value => value.id !== row.id), row].sort((a, b) => a.code.localeCompare(b.code)))
  }

  async function act(row: ItemClass, action: 'edit' | 'view' | 'toggle' | 'delete') {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError('')
    try {
      if (action === 'delete') {
        await deleteItemClass(catalog, row.id, controller.signal)
        if (controller.signal.aborted) return
        setRows(current => current.filter(value => value.id !== row.id))
        setDeleting(null)
        return
      }
      const detail = await fetchItemClass(catalog, row.id, controller.signal)
      if (controller.signal.aborted) return
      if (action === 'toggle') {
        // The list omits options. A full PUT must preserve every option ID and price.
        const status = row.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'
        if (detail.status === status) { saved(detail); return }
        const result = await saveItemClass(catalog, row.id, classStatusRequest(detail, status), controller.signal)
        if (!controller.signal.aborted) saved(result)
      } else {
        setDialog({ viewing: action === 'view', detail })
      }
    } catch {
      if (!controller.signal.aborted) setError(action === 'delete' ? 'pos.classDeleteFailed'
        : action === 'toggle' ? 'pos.classSaveFailed' : 'pos.classLoadFailed')
    } finally {
      pending.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  const search = query.trim().toLowerCase()
  const filtered = rows.filter(row => (status === 'all' || row.status === status) && (type === 'all' || row.classType === type)
    && [row.code, row.name, row.description].some(value => value?.toLowerCase().includes(search)))
  const pages = useTablePagination(filtered, loading, JSON.stringify([query, status, type]))
  const refresh = () => setReload(value => value + 1)
  if (loading || failed) return <main className="pos-categories">
    <PosDirectoryState message={t(failed ? 'pos.classLoadFailed' : 'pos.loadingClasses')} error={failed} onRetry={failed ? refresh : undefined} />
  </main>

  return <main className="pos-categories pos-classes">
    <TablePanel className="pos-categories__panel" inert={!!dialog || !!deleting}>
      <TableToolbar search={<SearchField aria-label={t('pos.searchClasses')} placeholder={t('pos.searchClasses')}
        value={query} onChange={event => setQuery(event.target.value)} />}
        actions={<Button disabled={busy} onClick={() => { setError(''); setDialog({ viewing: false }) }}>
          <IconPlus />{t('pos.addClass')}</Button>} />
      {error && !deleting && <div role="alert" className="pos-categories__drag-error">
        {t(error)} <Button variant="secondary" disabled={busy} onClick={refresh}>{t('pos.retry')}</Button>
      </div>}
      <div ref={pages.tableRef} className="pos-categories__table-wrap">
        <table className="pos-categories__table" aria-busy={busy}>
          <thead><tr>
            <th>{t('pos.classCode')}</th><th>{t('pos.className')}</th>
            <th><span className="ui-column-heading">{t('pos.classType')}
              <ColumnFilter id="class-type-filter" label={t('pos.classType')} value={type} onChange={setType}
                options={[{ value: 'all', label: t('pos.allClassTypes') }, { value: 'ITEM', label: t('pos.item') },
                  { value: 'REMARK', label: t('pos.classRemark') }]} /></span></th>
            <th>{t('pos.description')}</th>
            <th><span className="ui-column-heading">{t('pos.status')}
              <ColumnFilter id="class-status-filter" label={t('pos.status')} value={status} onChange={setStatus}
                options={[{ value: 'all', label: t('pos.allStatuses') }, { value: 'ACTIVE', label: t('pos.active') },
                  { value: 'INACTIVE', label: t('pos.inactive') }]} /></span></th>
            <th><span className="sr-only">{t('pos.actions')}</span></th>
          </tr></thead>
          <tbody>{pages.rows.map(row => <tr key={row.id}>
            <td>{row.code}</td><td><strong>{row.name}</strong></td>
            <td>{t(row.classType === 'ITEM' ? 'pos.item' : 'pos.classRemark')}</td>
            <td className="pos-categories__description">{row.description || '—'}</td>
            <td><button type="button" role="switch" aria-checked={row.status === 'ACTIVE'}
              aria-label={t('pos.nameActive', { name: row.name })} disabled={busy}
              className={'pos-categories__status pos-categories__status--' + row.status.toLowerCase()}
              onClick={() => void act(row, 'toggle')}>{t(row.status === 'ACTIVE' ? 'pos.active' : 'pos.inactive')}</button></td>
            <td><div className="pos-categories__actions">
              <button type="button" disabled={busy} aria-label={t('pos.viewName', { name: row.name })}
                onClick={() => void act(row, 'view')}><IconEye /></button>
              <button type="button" disabled={busy} aria-label={t('pos.editName', { name: row.name })}
                onClick={() => void act(row, 'edit')}><IconPencil /></button>
              {row.status === 'INACTIVE' && <button type="button" disabled={busy} className="pos-categories__action--danger"
                aria-label={t('pos.deleteName', { name: row.name })} onClick={() => { setError(''); setDeleting(row) }}><IconTrash /></button>}
            </div></td>
          </tr>)}</tbody>
        </table>
        {!filtered.length && <PosDirectoryState message={t(rows.length ? 'pos.noMatchingClasses' : 'pos.noClasses')} />}
      </div>
      <div className="pos-pagination"><TablePagination id="class-pages" {...pages.pagination} pagesLabel={t('pos.itemClasses')} menuPortal /></div>
    </TablePanel>
    {dialog && <ItemClassDialog catalog={catalog} {...dialog} onClose={() => setDialog(null)} onSaved={saved} />}
    <ConfirmDialog open={!!deleting} title={t('pos.deleteClass')} description={t('pos.confirmDeleteClass', { name: deleting?.name })}
      busy={busy} error={error ? t(error) : ''} onConfirm={() => { if (deleting) void act(deleting, 'delete') }}
      onCancel={() => { if (!busy) { setError(''); setDeleting(null) } }} />
  </main>
}
