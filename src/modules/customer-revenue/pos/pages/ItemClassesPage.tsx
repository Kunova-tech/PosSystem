import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { IconFolder, IconPlus } from '@/components/icons/Icons'
import { Button } from '@/components/ui/Button'
import { ColumnFilter } from '@/components/ui/ColumnFilter'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { SearchField } from '@/components/ui/SearchField'
import { TablePagination } from '@/components/ui/TablePagination'
import { TablePanel } from '@/components/ui/TablePanel'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { useTablePagination } from '@/components/ui/useTablePagination'
import { CentralCatalogGate } from '../components/CentralCatalogGate'
import { ItemClassEditor } from '../components/ItemClassEditor'
import { ItemClassNotice } from '../components/ItemClassNotice'
import { ItemClassSkeleton } from '../components/ItemClassSkeleton'
import { PosDirectoryState } from '../components/PosDirectoryState'
import { usePosCatalog } from '../hooks/usePosCatalog'
import { posOwnerKey, type PosCatalogContext } from '../services/posCatalogService'
import { fetchItems, isOpenItemPricingConflict, type ItemResponse } from '../services/itemService'
import { ApiError } from '@/services/httpClient'
import { classStatusRequest, itemsRequiringClass } from '../services/itemClassForm'
import {
  deleteItemClass, fetchItemClass, fetchItemClasses, fetchSelectableItems, saveItemClass,
  type ClassDetail, type ClassType, type ItemClass, type ItemClassSummary, type SelectableItem,
} from '../services/itemClassService'
import './CategoriesPage.css'
import './PosDirectory.css'
import './ItemClassesPage.css'

export function ItemClassesPage() {
  const { t } = useTranslation()
  const { catalog, loading, error, retry } = usePosCatalog()
  if (!catalog && loading) return <ItemClassSkeleton page label={t('pos.loadingPosCatalog')} />
  if (!catalog && !error) return <CentralCatalogGate>{central => <ClassDirectory catalog={central} />}</CentralCatalogGate>
  if (!catalog) return <main className="pos-categories">
    <PosDirectoryState message={t(error ? 'pos.couldNotLoadPosCatalog' : 'pos.selectCompanyOrGroup')}
      error={!!error} onRetry={error ? retry : undefined} />
  </main>
  return <ClassDirectory key={posOwnerKey(catalog) + ':' + catalog.catalogId} catalog={catalog} />
}

function useSelectableItems(catalog: PosCatalogContext, editorKey: string | null) {
  const [result, setResult] = useState<{ key: string; items: SelectableItem[] | null }>()
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    setResult(undefined)
    if (!editorKey) return
    const controller = new AbortController()
    fetchSelectableItems(catalog, controller.signal)
      .then(items => { if (!controller.signal.aborted) setResult({ key: editorKey, items }) })
      .catch(() => { if (!controller.signal.aborted) setResult({ key: editorKey, items: null }) })
    return () => controller.abort()
  }, [catalog, editorKey, retry])

  const current = result?.key === editorKey ? result : undefined
  return {
    items: current?.items ?? [],
    loading: !!editorKey && !current,
    failed: current?.items === null,
    retry: () => setRetry(value => value + 1),
  }
}

function ClassDirectory({ catalog }: { catalog: PosCatalogContext }) {
  const { t } = useTranslation()
  const [rows, setRows] = useState<ItemClassSummary[]>([])
  const [query, setQuery] = useState('')
  const [type, setType] = useState('all')
  const [status, setStatus] = useState('all')
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<number | 'new' | null>(null)
  const [detail, setDetail] = useState<ClassDetail>()
  const [draftType, setDraftType] = useState<ClassType>()
  const [dirty, setDirty] = useState(false)
  const [discard, setDiscard] = useState<number | 'new' | null>(null)
  const [revision, setRevision] = useState(0)
  const [items, setItems] = useState<ItemResponse[] | null>(null)
  const [usageFailed, setUsageFailed] = useState(false)
  const [checkingUsage, setCheckingUsage] = useState(false)
  const [usageRetry, setUsageRetry] = useState(0)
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

  useEffect(() => {
    const controller = new AbortController()
    setUsageFailed(false)
    setCheckingUsage(true)
    fetchItems(catalog, controller.signal)
      .then(data => { if (!controller.signal.aborted) setItems(data) })
      .catch(() => {
        if (controller.signal.aborted) return
        setItems(null)
        setUsageFailed(true)
      })
      .finally(() => { if (!controller.signal.aborted) setCheckingUsage(false) })
    return () => controller.abort()
  }, [catalog, usageRetry])

  function select(id: number | 'new' | null) {
    setDirty(false)
    setError('')
    setDraftType(undefined)
    setSelected(id)
    setDetail(undefined)
    setRevision(value => value + 1)
  }

  function open(id: number | 'new') {
    if (dirty) setDiscard(id)
    else select(id)
  }

  function saved(row: ClassDetail) {
    select(row.id)
    setDetail(row)
    const summary = { ...row, optionCount: row.options.length }
    setRows(current => [...current.filter(value => value.id !== row.id), summary].sort((a, b) => a.code.localeCompare(b.code)))
  }

  async function act(row: ItemClass, action: 'toggle' | 'delete') {
    if (pending.current) return
    const deactivating = action === 'toggle' && row.status === 'ACTIVE'
    // Show known dependencies immediately. A background refresh must never trigger a write.
    if (deactivating && items && itemsRequiringClass(items, row.id).length) {
      setError('pos.classDeactivateBlocked')
      if (!checkingUsage) setUsageRetry(value => value + 1)
      return
    }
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
        select(null)
        return
      }
      const detail = await fetchItemClass(catalog, row.id, controller.signal)
      if (controller.signal.aborted) return
      // A status-only PUT must preserve all option IDs and legacy display orders.
      const status = row.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'
      if (detail.status === status) { saved(detail); return }
      const result = await saveItemClass(catalog, row.id, classStatusRequest(detail, status), controller.signal)
      if (!controller.signal.aborted) saved(result)
    } catch (cause) {
      if (controller.signal.aborted) return
      if (isOpenItemPricingConflict(cause)) {
        setError('pos.openItemPricingConflict')
        return
      }
      if (deactivating && cause instanceof ApiError && cause.status === 409) {
        setError('pos.classDeactivateConflict')
        setUsageRetry(value => value + 1)
        return
      }
      if (!controller.signal.aborted) setError(action === 'delete' ? 'pos.classDeleteFailed'
        : 'pos.classSaveFailed')
    } finally {
      pending.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  const search = query.trim().toLowerCase()
  const filtered = rows.filter(row => (status === 'all' || row.status === status) && (type === 'all' || row.classType === type)
    && [row.code, row.name, row.description].some(value => value?.toLowerCase().includes(search)))
  const pages = useTablePagination(filtered, loading, JSON.stringify([query, status, type]))
  const activeId = selected ?? ((busy || dirty || deleting) && detail ? detail.id : pages.rows[0]?.id)
  const current = detail?.id === activeId ? detail : undefined
  const editorKey = String(activeId) + ':' + revision
  // Start the lookup alongside detail. The returned detail takes precedence over the list summary.
  const initialType = activeId === 'new' ? 'ITEM' : current?.classType ?? pages.rows.find(row => row.id === activeId)?.classType
  const selectable = useSelectableItems(catalog, (draftType ?? initialType) === 'ITEM' ? editorKey : null)
  const showDependencies = error === 'pos.classDeactivateBlocked' || error === 'pos.classDeactivateConflict'
  const requiredBy = showDependencies && current && items
    ? itemsRequiringClass(items, current.id) : []
  useEffect(() => {
    if (typeof activeId !== 'number' || current) return
    const controller = new AbortController()
    setError('')
    fetchItemClass(catalog, activeId, controller.signal)
      .then(data => { if (!controller.signal.aborted) setDetail(data) })
      .catch(() => { if (!controller.signal.aborted) setError('pos.classLoadFailed') })
    return () => controller.abort()
  }, [catalog, activeId, current, revision])

  const refresh = () => setReload(value => value + 1)
  if (loading) return <ItemClassSkeleton page label={t('pos.loadingClasses')} />
  if (failed) return <main className="pos-categories">
    <PosDirectoryState message={t('pos.classLoadFailed')} error onRetry={refresh} />
  </main>

  return <main className="pos-categories pos-classes">
    <TablePanel className="pos-categories__panel" inert={!!deleting || discard !== null}>
      <TableToolbar search={<SearchField aria-label={t('pos.searchClasses')} placeholder={t('pos.searchClasses')}
        value={query} onChange={event => setQuery(event.target.value)} />}
        filters={<div className="pos-classes__filters">
          <span className="ui-column-heading">{t('pos.classType')}
            <ColumnFilter id="class-type-filter" label={t('pos.classType')} value={type} onChange={setType}
              options={[{ value: 'all', label: t('pos.allClassTypes') }, { value: 'ITEM', label: t('pos.item') },
                { value: 'REMARK', label: t('pos.classRemark') }]} /></span>
          <span className="ui-column-heading">{t('pos.status')}
            <ColumnFilter id="class-status-filter" label={t('pos.status')} value={status} onChange={setStatus}
              options={[{ value: 'all', label: t('pos.allStatuses') }, { value: 'ACTIVE', label: t('pos.active') },
                { value: 'INACTIVE', label: t('pos.inactive') }]} /></span>
        </div>}
        actions={<Button disabled={busy} onClick={() => open('new')}><IconPlus />{t('pos.addClass')}</Button>} />
      <div className="pos-classes__workspace">
        <div ref={pages.tableRef} className="pos-classes__library">
          <table aria-label={t('pos.itemClasses')}><tbody>{pages.rows.map(row => <tr key={row.id}>
            <td><button type="button" disabled={busy} aria-pressed={activeId === row.id}
              onClick={() => { if (row.id !== activeId) open(row.id) }}>
              <span className="pos-class-symbol" data-type={row.classType} aria-hidden="true">{row.classType === 'ITEM' ? <IconFolder /> : 'Aa'}</span>
              <span className="pos-classes__library-text">
                <strong title={row.name}>{row.name}</strong>
                <small>{row.code} · {t(row.classType === 'ITEM' ? 'pos.item' : 'pos.classRemark')}</small>
              </span>
              <span className="pos-classes__library-meta">
                {row.optionCount !== undefined && <span className="pos-class-count"
                  title={t('pos.classOptions')} aria-label={t('pos.classOptions') + ' ' + row.optionCount}>{row.optionCount}</span>}
                {row.status === 'INACTIVE' && <small>{t('pos.inactive')}</small>}
              </span>
            </button></td>
          </tr>)}</tbody></table>
          {!filtered.length && <p>{t(rows.length ? 'pos.noMatchingClasses' : 'pos.noClasses')}</p>}
        </div>
        <div className="pos-classes__workspace-body">
          {requiredBy.length === 0 && (error === 'pos.classDeactivateBlocked' ? <ItemClassNotice role="status" tone={items ? 'info' : 'warning'}>
            {t(!items ? 'pos.classUsageUnavailable' : 'pos.classUsageChanged')}
          </ItemClassNotice> : error && !deleting && <ItemClassNotice>{t(error)} <Button variant="secondary" disabled={busy || dirty}
            onClick={() => select(activeId ?? null)}>{t('pos.retry')}</Button></ItemClassNotice>)}
          {activeId === 'new' || current ? <ItemClassEditor key={editorKey} selectable={selectable}
            onTypeChange={type => setDraftType(type === initialType ? undefined : type)}
            catalog={catalog} detail={current} busy={busy} dirty={dirty} onBusy={setBusy}
            checkingUsage={showDependencies && checkingUsage}
            requiredBy={requiredBy}
            onDirty={setDirty}
            onClose={() => select(current?.id ?? null)} onSaved={saved}
            onToggle={() => { if (current) void act(current, 'toggle') }}
            onDelete={() => { if (current) { setError(''); setDeleting(current) } }}
            items={items} usageFailed={usageFailed} retryUsage={() => setUsageRetry(value => value + 1)} />
            : !error && (activeId ? <ItemClassSkeleton label={t('pos.loadingClasses')} />
              : <p role="status">{t('pos.noClassOptions')}</p>)}
        </div>
      </div>
      <div className="pos-pagination"><TablePagination id="class-pages" {...pages.pagination} pagesLabel={t('pos.itemClasses')} menuPortal /></div>
    </TablePanel>
    <ConfirmDialog open={discard !== null} title={t('pos.discardClassChanges')} description={t('pos.unsavedClass')}
      confirmLabel={t('pos.discardClass')} onCancel={() => setDiscard(null)}
      onConfirm={() => { select(discard); setDiscard(null) }} />
    <ConfirmDialog open={!!deleting} title={t('pos.deleteClass')} description={t('pos.confirmDeleteClass', { name: deleting?.name })}
        busy={busy} error={error ? t(error) : ''} onConfirm={() => { if (deleting) void act(deleting, 'delete') }}
      onCancel={() => { if (!busy) { setError(''); setDeleting(null) } }} />
  </main>
}
