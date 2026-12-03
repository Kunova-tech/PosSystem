import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { IconButton } from '@/components/ui/IconButton'
import { SelectField } from '@/components/ui/SelectField'
import { TablePanel } from '@/components/ui/TablePanel'
import { TablePagination } from '@/components/ui/TablePagination'
import { useTablePagination } from '@/components/ui/useTablePagination'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { ColumnFilter } from '@/components/ui/ColumnFilter'
import { TextField } from '@/components/ui/TextField'
import { SearchField } from '@/components/ui/SearchField'
import { IconPlus, IconPencil, IconTrash, IconX, IconRefresh } from '@/components/icons/Icons'
import { useCompanyStore } from '@/stores/companyStore'
import { ApiError } from '@/services/httpClient'
import { fetchCategories, type CategoryResponse } from '../services/categoryService'
import { createItem, deleteItem, fetchItem, fetchItems, updateItem, type ItemResponse } from '../services/itemService'
import { buildItemRequest, itemToDraft, newItemDraft, type ItemDraft, type PriceDraft } from '../services/itemForm'
import './ItemsPage.css'
import './PosDirectory.css'

export function ItemsPage() {
  const companyId = useCompanyStore(state => state.companyId)
  if (!companyId) return <main className="pos-items"><div className="pos-items__empty"><strong>Select a company</strong><p>Choose a company to view its items.</p></div></main>
  return <CompanyItemsPage key={companyId} companyId={companyId} />
}

function CompanyItemsPage({ companyId }: { companyId: string }) {
  const [items, setItems] = useState<ItemResponse[]>([])
  const [categories, setCategories] = useState<CategoryResponse[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [categoryError, setCategoryError] = useState('')
  const [actionError, setActionError] = useState('')
  const [requiresRefresh, setRequiresRefresh] = useState(false)
  const [reload, setReload] = useState(0)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<ItemResponse | null>(null)
  const [draft, setDraft] = useState<ItemDraft>(newItemDraft)
  const [formError, setFormError] = useState('')
  const [validationAttempted, setValidationAttempted] = useState(false)
  const [conflictingCode, setConflictingCode] = useState('')
  const [saving, setSaving] = useState(false)
  const [openingId, setOpeningId] = useState<number | null>(null)
  const [statusUpdatingId, setStatusUpdatingId] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<ItemResponse | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const requests = useRef<AbortController | null>(null)
  const writeBusy = useRef(false)
  const priceKey = useRef(1)
  const focusPriceKey = useRef<string | null>(null)
  const dialogRef = useRef<HTMLElement>(null)
  const dialogTrigger = useRef<HTMLElement | null>(null)
  const addButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    requests.current = controller
    setLoading(true)
    setLoadError('')
    setCategoryError('')
    void Promise.allSettled([fetchItems(companyId, controller.signal), fetchCategories(companyId, controller.signal)]).then(([itemResult, categoryResult]) => {
      if (controller.signal.aborted) return
      if (itemResult.status === 'fulfilled') {
        setItems(itemResult.value)
        setActionError('')
        setRequiresRefresh(false)
      } else setLoadError('Could not load items. Check the backend connection and try again.')
      if (categoryResult.status === 'fulfilled' && Array.isArray(categoryResult.value)
        && categoryResult.value.every(category => String(category.companyId) === companyId && Number.isSafeInteger(category.id) && category.id > 0)) {
        setCategories(categoryResult.value)
      } else {
        setCategories([])
        setCategoryError('Could not load categories. Refresh before creating or editing items.')
      }
      setLoading(false)
    })
    return () => controller.abort()
  }, [companyId, reload])

  useEffect(() => {
    if (!dialogOpen) return
    const previous = dialogTrigger.current
    dialogRef.current?.querySelector<HTMLInputElement>('input:not(:disabled)')?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !writeBusy.current) setDialogOpen(false)
      if (event.key !== 'Tab') return
      const controls = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled):not([tabindex="-1"]), input:not(:disabled), textarea:not(:disabled), [tabindex="0"]') ?? []).filter(control => control.getClientRects().length > 0)
      const first = controls[0], last = controls[controls.length - 1]
      if (!first) { event.preventDefault(); dialogRef.current?.focus(); return }
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      if (previous?.isConnected) previous.focus()
      else addButton.current?.focus()
    }
  }, [dialogOpen])

  useEffect(() => {
    if (focusPriceKey.current) {
      document.getElementById(`pos-item-price-${focusPriceKey.current}`)?.focus()
      focusPriceKey.current = null
    }
  }, [draft.prices.length])

  const categoryById = useMemo(() => new Map(categories.map(category => [category.id, category])), [categories])
  const categoryOptions = useMemo(() => [{ value: '', label: 'None' }, ...[...categories].sort((a, b) => a.displayOrder - b.displayOrder || a.id - b.id).map(category => {
    const path = [category.name], visited = new Set([category.id])
    let parent = category.parentId === null ? undefined : categoryById.get(category.parentId)
    while (parent && !visited.has(parent.id)) {
      visited.add(parent.id)
      path.unshift(parent.name)
      parent = parent.parentId === null ? undefined : categoryById.get(parent.parentId)
    }
    return { value: String(category.id), label: `${path.join(' / ')} · ${category.code}${category.status === 'INACTIVE' ? ' (Inactive)' : ''}` }
  })], [categories, categoryById])
  const filteredItems = useMemo(() => [...items].sort((a, b) => a.code.localeCompare(b.code) || a.id - b.id).filter(item => {
    const text = `${item.code} ${item.description} ${item.barcode ?? ''} ${categoryById.get(item.categoryId ?? -1)?.name ?? ''}`.toLowerCase()
    return text.includes(query.trim().toLowerCase()) && (statusFilter === 'all' || item.status === statusFilter)
  }), [items, query, statusFilter, categoryById])
  const itemPages = useTablePagination(filteredItems, loading, `${query}\u0000${statusFilter}`)
  const activeCount = items.filter(item => item.status === 'ACTIVE').length
  const busy = saving || deleting || openingId !== null || statusUpdatingId !== null
  const cannotEdit = busy || requiresRefresh || Boolean(categoryError) || Boolean(deleteTarget)
  function getFieldErrors() {
    const errors: Record<string, string> = {}
    for (const [field, label] of [['code', 'Item code'], ['description', 'Description'], ['uomCode', 'UOM code']] as const) {
      if (!draft[field].trim()) errors[field] = `${label} is required.`
    }
    const normalizedCode = draft.code.trim().toLowerCase()
    if (normalizedCode && (conflictingCode === normalizedCode || items.some(item => item.id !== editingItem?.id && item.code.trim().toLowerCase() === normalizedCode))) errors.code = 'Item code is already in use.'
    const priceNames = draft.prices.map(price => price.priceName.trim().toLowerCase())
    for (const price of draft.prices) {
      if (!price.priceName.trim()) errors[`name-${price.key}`] = 'Price name is required.'
      else if (priceNames.filter(name => name === price.priceName.trim().toLowerCase()).length > 1) errors[`name-${price.key}`] = 'Price name is already used in this item.'
      if (!price.amount.trim()) errors[`amount-${price.key}`] = 'Selling price is required.'
    }
    return errors
  }
  const fieldErrors = validationAttempted ? getFieldErrors() : {}

  function fieldProps(field: string, id: string) {
    return { id, hasError: Boolean(fieldErrors[field]), 'aria-invalid': Boolean(fieldErrors[field]), 'aria-describedby': fieldErrors[field] ? `${id}-error` : undefined }
  }
  function fieldMessage(field: string, id: string) {
    return fieldErrors[field] ? <small id={`${id}-error`} className="pos-items__field-error" role="alert">{fieldErrors[field]}</small> : null
  }

  function clearFieldError() { if (!requiresRefresh) setFormError('') }
  function patchDraft(patch: Partial<ItemDraft>) { clearFieldError(); if ('code' in patch) setConflictingCode(''); setDraft(current => ({ ...current, ...patch })) }
  function patchPrice(key: string, patch: Partial<PriceDraft>) { clearFieldError(); setDraft(current => ({ ...current, prices: current.prices.map(price => price.key === key ? { ...price, ...patch } : price) })) }
  function closeDialog() { if (!writeBusy.current) setDialogOpen(false) }
  function openCreate() {
    if (writeBusy.current || cannotEdit) return
    dialogTrigger.current = addButton.current
    setDraft(newItemDraft())
    setEditingItem(null)
    setFormError('')
    setValidationAttempted(false)
    setConflictingCode('')
    setDialogOpen(true)
  }

  async function openEdit(itemId: number, trigger: HTMLButtonElement) {
    const controller = requests.current
    if (writeBusy.current || cannotEdit || !controller || controller.signal.aborted) return
    dialogTrigger.current = trigger
    writeBusy.current = true
    setOpeningId(itemId)
    setActionError('')
    try {
      // Load the complete current price list before editing a PUT replacement.
      const item = await fetchItem(companyId, String(itemId), controller.signal)
      if (controller.signal.aborted) return
      setItems(current => current.map(row => row.id === item.id ? item : row))
      setEditingItem(item)
      setDraft(itemToDraft(item))
      setFormError('')
      setValidationAttempted(false)
      setConflictingCode('')
      setDialogOpen(true)
    } catch {
      if (!controller.signal.aborted) setActionError('Could not open this item. Refresh the list and try again.')
    } finally {
      writeBusy.current = false
      if (!controller.signal.aborted) setOpeningId(null)
    }
  }

  async function saveItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const controller = requests.current
    if (writeBusy.current || requiresRefresh || !controller || controller.signal.aborted) return
    setValidationAttempted(true)
    const errors = getFieldErrors()
    if (Object.keys(errors).length) {
      setFormError('')
      const invalidIds = new Set(Object.keys(errors).map(field => field === 'code' ? 'pos-item-code' : field === 'description' ? 'pos-item-description' : field === 'uomCode' ? 'pos-item-uom'
        : field.startsWith('name-') ? `pos-item-price-${field.slice(5)}` : `pos-item-amount-${field.slice(7)}`))
      Array.from(event.currentTarget.querySelectorAll<HTMLInputElement>('input[required]')).find(input => invalidIds.has(input.id))?.focus()
      return
    }
    let body
    try {
      body = buildItemRequest(draft)
      if (body.categoryId !== null && !categoryById.has(body.categoryId)) throw new Error('Select a category from this company.')
      const existingIds = new Set(editingItem?.prices.map(price => price.id) ?? [])
      if (body.prices.some(price => price.id !== null && !existingIds.has(price.id))) throw new Error('Could not verify this price list. Reopen the item.')
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Check the item fields.')
      return
    }
    writeBusy.current = true
    setSaving(true)
    setFormError('')
    try {
      const { status: _status, ...createBody } = body
      const saved = editingItem ? await updateItem(companyId, String(editingItem.id), body, controller.signal) : await createItem(companyId, createBody, controller.signal)
      if (controller.signal.aborted) return
      setItems(current => [...current.filter(item => item.id !== saved.id), saved])
      setQuery('')
      setStatusFilter('all')
      itemPages.pagination.onPageChange(1)
      setDialogOpen(false)
      setMessage('Item saved.')
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.status === 409) {
        try {
          const latest = await fetchItems(companyId, controller.signal)
          if (controller.signal.aborted) return
          if (latest.some(item => item.id !== editingItem?.id && item.code.trim().toLowerCase() === draft.code.trim().toLowerCase())) {
            setConflictingCode(draft.code.trim().toLowerCase())
            setFormError('')
          } else setFormError('This item conflicts with existing data. Its code may be reserved by a deleted item, or its category or prices changed.')
        } catch {
          if (!controller.signal.aborted) setFormError('Could not check the conflicting item. Close and refresh the list.')
        }
      } else if (error instanceof ApiError && error.status === 400) {
        setFormError('Check the item fields, price names and default price.')
      } else {
        setRequiresRefresh(true)
        setFormError('Could not confirm the save. Close and refresh the list before trying again.')
      }
    } finally {
      writeBusy.current = false
      if (!controller.signal.aborted) setSaving(false)
    }
  }

  async function toggleStatus(itemId: number) {
    const controller = requests.current
    if (writeBusy.current || requiresRefresh || dialogOpen || deleteTarget || !controller || controller.signal.aborted) return
    writeBusy.current = true
    setStatusUpdatingId(itemId)
    setActionError('')
    let attemptedSave = false
    try {
      const latest = await fetchItem(companyId, String(itemId), controller.signal)
      if (controller.signal.aborted) return
      const body = buildItemRequest(itemToDraft(latest))
      body.status = latest.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'
      attemptedSave = true
      const saved = await updateItem(companyId, String(itemId), body, controller.signal)
      if (controller.signal.aborted) return
      setItems(current => current.map(item => item.id === saved.id ? saved : item))
      setMessage(`${saved.description} is now ${saved.status.toLowerCase()}.`)
    } catch {
      if (controller.signal.aborted) return
      setActionError('Could not confirm the status change. Refresh the list before trying again.')
      if (attemptedSave) setRequiresRefresh(true)
    } finally {
      writeBusy.current = false
      if (!controller.signal.aborted) setStatusUpdatingId(null)
    }
  }

  function openDelete(item: ItemResponse) {
    if (writeBusy.current || busy || dialogOpen || deleteTarget || requiresRefresh || item.status !== 'INACTIVE') return
    setDeleteError('')
    setDeleteTarget(item)
  }

  function closeDelete() {
    if (writeBusy.current) return
    setDeleteTarget(null)
    setDeleteError('')
  }

  async function confirmDelete() {
    const controller = requests.current
    if (!deleteTarget || writeBusy.current || requiresRefresh || !controller || controller.signal.aborted) return
    if (!items.some(item => item.id === deleteTarget.id && item.status === 'INACTIVE')) return
    writeBusy.current = true
    setDeleting(true)
    setDeleteError('')
    try {
      await deleteItem(companyId, String(deleteTarget.id), controller.signal)
      if (controller.signal.aborted) return
      setItems(current => current.filter(item => item.id !== deleteTarget.id))
      setDeleteTarget(null)
      setMessage(`${deleteTarget.description} deleted.`)
    } catch (error) {
      if (controller.signal.aborted) return
      setRequiresRefresh(true)
      setDeleteError(error instanceof ApiError && error.status === 409
        ? 'The item may now be active. Cancel and refresh before trying again.'
        : error instanceof ApiError && error.status === 404
          ? 'The item or company is no longer available. Cancel and refresh the list.'
          : 'Could not confirm deletion. Cancel and refresh before trying again.')
    } finally {
      writeBusy.current = false
      if (!controller.signal.aborted) setDeleting(false)
    }
  }

  function addPrice() {
    clearFieldError()
    const key = `new-${priceKey.current++}`
    focusPriceKey.current = key
    setDraft(current => ({ ...current, prices: [...current.prices, { key, id: null, priceName: '', amount: '', isDefault: false }] }))
  }
  function removePrice(key: string) {
    clearFieldError()
    setDraft(current => {
      if (current.prices.length <= 1) return current
      const remaining = current.prices.filter(price => price.key !== key)
      if (!remaining.some(price => price.isDefault)) remaining[0] = { ...remaining[0], isDefault: true }
      return { ...current, prices: remaining }
    })
  }

  if (loading) return <main className="pos-items"><div className="pos-items__empty" role="status">Loading items…</div></main>
  if (loadError) return <main className="pos-items"><div className="pos-items__empty"><p role="alert">{loadError}</p><Button onClick={() => setReload(value => value + 1)}>Retry</Button></div></main>

  return <main className="pos-items">
    <section className="pos-items__stats" aria-label="Item overview">
      <article><span className="pos-items__stat-icon pos-items__stat-icon--violet">▦</span><span><small>Total items</small><strong>{items.length}</strong></span><small>In this company</small></article>
      <article><span className="pos-items__stat-icon pos-items__stat-icon--green">✓</span><span><small>Active items</small><strong>{activeCount}</strong></span><small>Available for sale</small></article>
      <article><span className="pos-items__stat-icon pos-items__stat-icon--amber">◷</span><span><small>Inactive items</small><strong>{items.length - activeCount}</strong></span><small>Not available for sale</small></article>
    </section>
    <TablePanel className="pos-items__panel">
      <TableToolbar
        search={<SearchField value={query} onChange={event => setQuery(event.target.value)} placeholder="Search code, description or barcode" aria-label="Search items" />}

        actions={<><IconButton label="Refresh items" className="pos-items__refresh" disabled={busy || Boolean(deleteTarget)} onClick={() => setReload(value => value + 1)}><IconRefresh /></IconButton><Button ref={addButton} disabled={cannotEdit} onClick={openCreate}><IconPlus /> Add item</Button></>}
      />
      {categoryError || actionError ? <p className="pos-items__page-error" role="alert">{actionError || categoryError}</p> : null}
      <p className="sr-only" role="status">{message}</p>
      <div ref={itemPages.tableRef} className="pos-items__table-wrap"><table className="pos-items__table">
        <thead><tr><th scope="col">Item</th><th scope="col">Code / Barcode</th><th scope="col">Category</th><th scope="col">UOM</th><th scope="col">Default price</th><th scope="col"><span className="ui-column-heading">Status<ColumnFilter id="pos-item-status" label="Filter items by status" value={statusFilter} onChange={setStatusFilter} options={[{ value: 'all', label: 'All statuses' }, { value: 'ACTIVE', label: 'Active' }, { value: 'INACTIVE', label: 'Inactive' }]} /></span></th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{itemPages.rows.map(item => {
          const defaultPrice = item.prices.find(price => price.isDefault)!
          const category = item.categoryId === null ? undefined : categoryById.get(item.categoryId)
          return <tr key={item.id}>
            <td><div className="pos-items__item"><span className="pos-items__photo" aria-hidden="true">🍴</span><span><strong>{item.description}</strong><small>{item.shortDescription || item.longDescription || '—'}</small></span></div></td>
            <td><span className="pos-items__identifier"><strong>{item.code}</strong><small>{item.barcode || '—'}</small></span></td>
            <td><span className="pos-items__category">{category ? category.name : item.categoryId === null ? '—' : 'Unavailable category'}</span></td>
            <td><span className="pos-items__code">{item.uomCode}</span></td>
            <td><span className="pos-items__price"><strong>{defaultPrice.sellingPrice.toFixed(2)}</strong><small>{defaultPrice.priceName}{item.prices.length > 1 ? ` · ${item.prices.length} prices` : ''}</small></span></td>
            <td><button type="button" role="switch" aria-label={`${item.description} active`} aria-checked={item.status === 'ACTIVE'} aria-busy={statusUpdatingId === item.id} disabled={busy || requiresRefresh || dialogOpen || Boolean(deleteTarget)} className={`pos-items__status${item.status === 'ACTIVE' ? ' is-available' : ' is-unavailable'}`} onClick={() => void toggleStatus(item.id)}>{statusUpdatingId === item.id ? <span className="pos-items__spinner" aria-hidden="true" /> : null}{item.status === 'ACTIVE' ? 'Active' : 'Inactive'}</button></td>
            <td><div className="pos-items__actions">{item.status === 'INACTIVE'
              ? <button type="button" className="pos-items__action--danger" aria-label={`Delete ${item.description}`} disabled={busy || requiresRefresh || dialogOpen || Boolean(deleteTarget)} onClick={() => openDelete(item)}><IconTrash /></button>
              : <button type="button" aria-label={`Edit ${item.description}`} aria-busy={openingId === item.id} disabled={cannotEdit} onClick={event => void openEdit(item.id, event.currentTarget)}>{openingId === item.id ? <span className="pos-items__spinner" aria-hidden="true" /> : <IconPencil />}</button>}</div></td>
          </tr>
        })}</tbody>
      </table>{filteredItems.length === 0 ? <div className="pos-items__empty"><strong>{items.length ? 'No items found' : 'No items yet'}</strong><p>{items.length ? 'Try another search or status.' : 'Add the first item for this company.'}</p></div> : null}</div>
      <div className="pos-pagination" inert={busy || dialogOpen || Boolean(deleteTarget)}><TablePagination id="pos-item-page-size" {...itemPages.pagination} pagesLabel="Item pages" menuPortal /></div>
    </TablePanel>

    <ConfirmDialog
      className="pos-items__delete-dialog"
      open={deleteTarget !== null}
      variant="deletion"
      title="Delete item?"
      description={<p>Remove <strong>{deleteTarget?.description}</strong> ({deleteTarget?.code}) from the catalog? Its record and prices will be kept.</p>}
      confirmLabel="Delete item"
      busyLabel="Deleting…"
      busy={deleting}
      error={deleteError}
      confirmDisabled={requiresRefresh || !deleteTarget || !items.some(item => item.id === deleteTarget.id && item.status === 'INACTIVE')}
      onConfirm={confirmDelete}
      onCancel={closeDelete}
    />

    {dialogOpen ? <div className="pos-items__scrim" onMouseDown={event => { if (event.target === event.currentTarget) closeDialog() }}>
      <section ref={dialogRef} tabIndex={-1} className="pos-items__dialog" role="dialog" aria-modal="true" aria-labelledby="item-dialog-title" aria-busy={saving}>
        <header><div><span className="pos-items__dialog-icon" aria-hidden="true">{editingItem ? '✎' : '+'}</span><h2 id="item-dialog-title">{editingItem ? 'Edit item' : 'Add item'}</h2></div><button type="button" disabled={saving} aria-label="Close dialog" onClick={closeDialog}><IconX /></button></header>
        <form id="pos-item-form" noValidate onSubmit={event => void saveItem(event)}>
          <label className="pos-items__field--id"><span>Item code <b>*</b></span><TextField {...fieldProps('code', 'pos-item-code')} required maxLength={50} disabled={saving} value={draft.code} onChange={event => patchDraft({ code: event.target.value })} placeholder="e.g. COF-001" />{fieldMessage('code', 'pos-item-code')}</label>
          <label className="pos-items__field--name"><span>Description <b>*</b></span><TextField {...fieldProps('description', 'pos-item-description')} required maxLength={150} disabled={saving} value={draft.description} onChange={event => patchDraft({ description: event.target.value })} placeholder="e.g. Vanilla Latte" />{fieldMessage('description', 'pos-item-description')}</label>
          <label className="pos-items__field--barcode"><span>Barcode</span><TextField maxLength={50} disabled={saving} value={draft.barcode} onChange={event => patchDraft({ barcode: event.target.value })} placeholder="Scan or enter barcode" /></label>
          <label className="pos-items__field--uom"><span>UOM code <b>*</b></span><TextField {...fieldProps('uomCode', 'pos-item-uom')} required maxLength={20} disabled={saving} value={draft.uomCode} onChange={event => patchDraft({ uomCode: event.target.value })} placeholder="e.g. CUP" />{fieldMessage('uomCode', 'pos-item-uom')}</label>
          <div className="pos-items__field pos-items__field--category"><label htmlFor="pos-item-category">Category</label><SelectField id="pos-item-category" label="Category" value={draft.categoryId} options={categoryOptions} disabled={saving} onChange={value => patchDraft({ categoryId: value })} /></div>
          <label className="pos-items__field--queue"><span>Kitchen queue</span><TextField maxLength={50} disabled={saving} value={draft.kitchenQueue} onChange={event => patchDraft({ kitchenQueue: event.target.value })} placeholder="e.g. BEVERAGE" /></label>
          <label className="pos-items__field--long-description"><span>Long description</span><textarea rows={3} maxLength={10000} disabled={saving} value={draft.longDescription} onChange={event => patchDraft({ longDescription: event.target.value })} /></label>
          <label className="pos-items__field--short-description"><span>Short description</span><textarea rows={2} maxLength={180} disabled={saving} value={draft.shortDescription} onChange={event => patchDraft({ shortDescription: event.target.value })} /></label>
          <label className="pos-items__field--kitchen-description"><span>Kitchen description</span><textarea rows={2} maxLength={300} disabled={saving} value={draft.kitchenDescription} onChange={event => patchDraft({ kitchenDescription: event.target.value })} /></label>
          <aside className="pos-items__settings">
            <h3>Item settings</h3>
            {([['weighingItem', 'Weighing item'], ['lotTracking', 'Lot tracking'], ['openItem', 'Open item']] as const).map(([field, label]) => <label className="pos-items__setting" key={field}><span>{label}</span><input type="checkbox" role="switch" aria-label={label} checked={draft[field]} disabled={saving} onChange={event => patchDraft({ [field]: event.target.checked })} /></label>)}
            {editingItem ? <div className="pos-items__field"><label htmlFor="pos-item-form-status">Status</label><SelectField id="pos-item-form-status" label="Item status" disabled={saving} value={draft.status} onChange={value => patchDraft({ status: value as ItemDraft['status'] })} options={[{ value: 'ACTIVE', label: 'Active' }, { value: 'INACTIVE', label: 'Inactive' }]} /></div> : null}
          </aside>
          <section className="pos-items__prices" aria-labelledby="pos-item-prices-title">
            <header><h3 id="pos-item-prices-title">Selling prices</h3><Button variant="secondary" disabled={saving} onClick={addPrice}><IconPlus /> Add price</Button></header>
            <div className="pos-items__price-head" aria-hidden="true"><span>Price name</span><span>Selling price</span><span>Default</span><span /></div>
            {draft.prices.map((price, index) => <div className={`pos-items__price-row${price.isDefault ? ' is-default' : ''}`} key={price.key}>
              <div className="pos-items__price-field"><TextField {...fieldProps(`name-${price.key}`, `pos-item-price-${price.key}`)} aria-label={`Price name ${index + 1}`} required maxLength={50} disabled={saving} value={price.priceName} onChange={event => patchPrice(price.key, { priceName: event.target.value })} placeholder="e.g. Regular" />{fieldMessage(`name-${price.key}`, `pos-item-price-${price.key}`)}</div>
              <div className="pos-items__price-field"><TextField {...fieldProps(`amount-${price.key}`, `pos-item-amount-${price.key}`)} type="text" inputMode="decimal" aria-label={`Selling price ${index + 1}`} required maxLength={32} disabled={saving} value={price.amount} onChange={event => patchPrice(price.key, { amount: event.target.value })} placeholder="0.00" />{fieldMessage(`amount-${price.key}`, `pos-item-amount-${price.key}`)}</div>
              <label className="pos-items__default-choice"><input type="radio" name="pos-item-default-price" aria-label={`Default price ${index + 1}`} disabled={saving} checked={price.isDefault} onChange={() => setDraft(current => ({ ...current, prices: current.prices.map(row => ({ ...row, isDefault: row.key === price.key })) }))} /><span className="sr-only">Default</span></label>
              <IconButton label={`Remove price ${index + 1}`} variant="ghost" className="pos-items__remove-price" disabled={saving || draft.prices.length === 1} onClick={() => removePrice(price.key)}><IconTrash /></IconButton>
            </div>)}
          </section>
          {formError ? <p className="pos-items__error" role="alert">{formError}</p> : null}
        </form>
        <footer className="pos-items__dialog-actions"><Button variant="secondary" disabled={saving} onClick={closeDialog}>Cancel</Button><Button type="submit" form="pos-item-form" disabled={saving || requiresRefresh}>{saving ? 'Saving…' : 'Save item'}</Button></footer>
      </section>
    </div> : null}
  </main>
}
