import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/TextField'
import { TablePanel } from '@/components/ui/TablePanel'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { SidebarSelect } from '@/components/navigation/SidebarSelect'
import { IconPlus, IconSearch, IconPencil, IconTrash, IconX } from '@/components/icons/Icons'
import { useCompanyStore } from '@/stores/companyStore'
import { ApiError } from '@/services/httpClient'
import { createCategory, fetchCategories, updateCategory, type CategoryResponse } from '../services/categoryService'
import './CategoriesPage.css'

type Category = {
  id: string
  name: string
  code: string
  itemPrefix: string
  description: string
  parentId: string | null
  status: 'active' | 'inactive'
  displayOrder: number
}

type CategoryRow = { category: Category; depth: number; hasChildren: boolean }

function getBranchIds(id: string, categories: Category[]): Set<string> {
  const ids = new Set([id])
  const pending = [id]
  while (pending.length) {
    const parentId = pending.pop()
    for (const category of categories) {
      if (category.parentId === parentId && !ids.has(category.id)) {
        ids.add(category.id)
        pending.push(category.id)
      }
    }
  }
  return ids
}

function toCategory(item: CategoryResponse): Category {
  return {
    id: String(item.id),
    parentId: item.parentId === null ? null : String(item.parentId),
    name: item.name,
    code: item.code,
    itemPrefix: item.itemPrefix ?? '',
    description: item.description ?? '',
    status: item.status === 'ACTIVE' ? 'active' : 'inactive',
    displayOrder: item.displayOrder,
  }
}

function buildVisibleRows(categories: Category[], query: string, status: 'all' | Category['status'], expandedIds: Set<string>): CategoryRow[] {
  const normalized = query.trim().toLowerCase()
  const rows: CategoryRow[] = []
  const visit = (parentId: string | null, depth: number): boolean => {
    let anyVisible = false
    categories.filter(category => category.parentId === parentId).forEach(category => {
      const hasChildren = categories.some(child => child.parentId === category.id)
      const matchesText = `${category.name} ${category.code} ${category.description} ${category.itemPrefix}`.toLowerCase().includes(normalized)
      const ownMatch = matchesText && (status === 'all' || category.status === status)
      const childStart = rows.length
      const childHasMatch = visit(category.id, depth + 1)
      const childRows = rows.splice(childStart)
      if (!ownMatch && !childHasMatch) return
      anyVisible = true
      rows.push({ category, depth, hasChildren })
      if (normalized || status !== 'all' || expandedIds.has(category.id)) rows.push(...childRows)
    })
    return anyVisible
  }
  visit(null, 0)
  return rows
}

export function CategoriesPage() {
  const companyId = useCompanyStore(state => state.companyId)
  if (!companyId) {
    return <main className="pos-categories"><div className="pos-categories__empty"><strong>Select a company</strong><p>Choose a company to view and create its categories.</p></div></main>
  }
  // Remounting clears the form and rows before another company's catalog is shown.
  return <CompanyCategoriesPage key={companyId} companyId={companyId} />
}

function CompanyCategoriesPage({ companyId }: { companyId: string }) {
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reload, setReload] = useState(0)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'all' | Category['status']>('all')
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set())
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [categoryStatus, setCategoryStatus] = useState<CategoryResponse['status']>('ACTIVE')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [itemPrefix, setItemPrefix] = useState('')
  const [description, setDescription] = useState('')
  const [parentId, setParentId] = useState('')
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const requests = useRef<AbortController | null>(null)
  const saveInProgress = useRef(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const dialogTrigger = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    requests.current = controller
    setLoading(true)
    setLoadError('')
    void fetchCategories(companyId, controller.signal).then(result => {
      if (controller.signal.aborted) return
      if (!Array.isArray(result) || result.some(item => String(item.companyId) !== companyId)) {
        throw new Error('Could not load the selected company’s categories.')
      }
      const rows = result.map(toCategory)
      setCategories(rows)
      setExpandedIds(new Set(rows.map(category => category.id)))
    }).catch(error => {
      if (!controller.signal.aborted) {
        setLoadError(error instanceof Error ? error.message : 'Could not load categories.')
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [companyId, reload])

  useEffect(() => {
    if (!dialogOpen || saving) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saveInProgress.current) {
        setDialogOpen(false)
        dialogTrigger.current?.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [dialogOpen, saving])

  const orderedCategories = useMemo(() => [...categories].sort((a, b) => a.displayOrder - b.displayOrder || Number(a.id) - Number(b.id)), [categories])
  const visibleRows = useMemo(() => buildVisibleRows(orderedCategories, query, status, expandedIds), [orderedCategories, query, status, expandedIds])
  const unavailableParentIds = useMemo(() => editingId ? getBranchIds(editingId, categories) : new Set<string>(), [editingId, categories])
  const parentOptions = useMemo(() => buildVisibleRows(orderedCategories, '', 'all', new Set(categories.map(category => category.id)))
    .filter(({ category }) => !unavailableParentIds.has(category.id)), [orderedCategories, categories, unavailableParentIds])
  const activeCount = categories.filter(category => category.status === 'active').length

  function openCreate() {
    dialogTrigger.current = addButton.current
    setEditingId(null)
    setCategoryStatus('ACTIVE')
    setName('')
    setCode('')
    setItemPrefix('')
    setDescription('')
    setParentId('')
    setFormError('')
    setDialogOpen(true)
  }

  function openEdit(category: Category, trigger: HTMLButtonElement) {
    dialogTrigger.current = trigger
    setEditingId(category.id)
    setCategoryStatus(category.status === 'active' ? 'ACTIVE' : 'INACTIVE')
    setName(category.name)
    setCode(category.code)
    setItemPrefix(category.itemPrefix)
    setDescription(category.description)
    setParentId(category.parentId ?? '')
    setFormError('')
    setDialogOpen(true)
  }

  function closeDialog() {
    if (saveInProgress.current) return
    setDialogOpen(false)
    dialogTrigger.current?.focus()
  }

  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const controller = requests.current
    if (saveInProgress.current || !controller || controller.signal.aborted) return
    if (!name.trim() || !code.trim()) {
      setFormError('Enter a category name and code.')
      return
    }
    if (name.trim().length > (editingId ? 50 : 150)) {
      setFormError(`Category name must be ${editingId ? 50 : 150} characters or fewer.`)
      return
    }
    if (parentId && !categories.some(category => category.id === parentId)) {
      setFormError('Select a parent category from this company.')
      return
    }
    if (parentId && unavailableParentIds.has(parentId)) {
      setFormError('A category cannot be placed inside itself or one of its descendants.')
      return
    }
    saveInProgress.current = true
    setSaving(true)
    setFormError('')
    try {
      const body = {
        name: name.trim(),
        code: code.trim(),
        description: description.trim() || null,
        itemPrefix: itemPrefix.trim() || null,
        parentId: parentId ? Number(parentId) : null,
      }
      const result = editingId
        ? await updateCategory(companyId, editingId, { ...body, status: categoryStatus }, controller.signal)
        : await createCategory(companyId, body, controller.signal)
      if (controller.signal.aborted) return
      if (String(result.companyId) !== companyId) throw new Error('The saved category did not match the selected company.')
      if (editingId && String(result.id) !== editingId) throw new Error('The saved category did not match the selected category.')
      const saved = toCategory(result)
      setCategories(current => [...current.filter(category => category.id !== saved.id), saved])
      setExpandedIds(new Set([...categories.map(category => category.id), saved.id]))
      setQuery('')
      setStatus('all')
      setDialogOpen(false)
      dialogTrigger.current?.focus()
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.status === 409) {
        setFormError('The category code is already in use, or the parent category changed. Check the code and parent before saving again.')
      } else if (error instanceof ApiError && error.status === 400) {
        setFormError('Check the category fields and parent, then try again.')
      } else if (error instanceof ApiError && error.status === 404) {
        setFormError('The category or company is no longer available. Close this form and refresh the list.')
      } else {
        setFormError('Could not confirm the save. Close this form and refresh the list before retrying.')
      }
    } finally {
      saveInProgress.current = false
      if (!controller.signal.aborted) setSaving(false)
    }
  }

  if (loading) return <main className="pos-categories"><div className="pos-categories__empty" role="status">Loading categories…</div></main>
  if (loadError) return <main className="pos-categories"><div className="pos-categories__empty"><p role="alert">{loadError}</p><Button onClick={() => setReload(value => value + 1)}>Retry</Button></div></main>

  return <main className="pos-categories">
    <section className="pos-categories__stats" aria-label="Category overview">
      <article className="pos-categories__stat"><span className="pos-categories__stat-icon pos-categories__stat-icon--violet">▦</span><div><span>Total categories</span><strong>{categories.length}</strong></div><small>In this company</small></article>
      <article className="pos-categories__stat"><span className="pos-categories__stat-icon pos-categories__stat-icon--green">✓</span><div><span>Active categories</span><strong>{activeCount}</strong></div><small>In this company</small></article>
      <article className="pos-categories__stat"><span className="pos-categories__stat-icon pos-categories__stat-icon--amber">◈</span><div><span>Products assigned</span><strong>—</strong></div><small>Item counts not available yet</small></article>
    </section>

    <TablePanel className="pos-categories__panel pos-categories__category-panel">
      <TableToolbar
        search={<><IconSearch /><TextField type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search categories" aria-label="Search categories" /></>}
        filters={<SidebarSelect id="pos-category-status" label="Status" value={status} onChange={value => setStatus(value as typeof status)} options={[{ value: 'all', label: 'All statuses' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />}
        actions={<><Button variant="secondary" disabled={saving} onClick={() => setReload(value => value + 1)}>Refresh</Button><Button ref={addButton} onClick={openCreate}><IconPlus /> Add category</Button></>}
      />
      <p className="pos-categories__drag-hint">Edit a category to change its details, parent or status. Deletion and manual ordering will be available later.</p>
      <div className="pos-categories__table-wrap">
        <table className="pos-categories__table">
          <thead><tr><th scope="col">Category</th><th scope="col">Category code</th><th scope="col">Category description</th><th scope="col">Item prefix</th><th scope="col">Products</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{visibleRows.map(({ category, depth, hasChildren }) => <tr key={category.id}>
            <td><div className="pos-categories__category" style={{ '--category-depth': depth } as CSSProperties}>
              {hasChildren ? <button type="button" className={`pos-categories__tree-toggle${expandedIds.has(category.id) || query || status !== 'all' ? ' is-expanded' : ''}`} aria-expanded={Boolean(expandedIds.has(category.id) || query || status !== 'all')} aria-label={`${expandedIds.has(category.id) ? 'Collapse' : 'Expand'} ${category.name}`} onClick={() => setExpandedIds(current => { const next = new Set(current); if (next.has(category.id)) next.delete(category.id); else next.add(category.id); return next })}>›</button> : <span className="pos-categories__tree-spacer" />}
              <span className="pos-categories__category-icon" aria-hidden="true">🏷️</span><span><strong>{category.name}</strong><small><em className="pos-categories__level">{depth === 0 ? 'Parent' : depth === 1 ? 'Child' : `Level ${depth + 1}`}</em></small></span>
            </div></td>
            <td><span className="pos-categories__code">{category.code}</span></td>
            <td className="pos-categories__description">{category.description || '—'}</td>
            <td>{category.itemPrefix ? <span className="pos-categories__code">{category.itemPrefix}</span> : '—'}</td>
            <td><span title="Item counts are not available yet">—</span></td>
            <td><span className={`pos-categories__status pos-categories__status--${category.status}`}>{category.status === 'active' ? 'Active' : 'Inactive'}</span></td>
            <td><div className="pos-categories__actions"><button type="button" aria-label={`Edit ${category.name}`} onClick={event => openEdit(category, event.currentTarget)}><IconPencil /></button><button type="button" disabled aria-label={`Delete ${category.name}`} title="Deletion is not available yet"><IconTrash /></button></div></td>
          </tr>)}</tbody>
        </table>
        {visibleRows.length === 0 ? <div className="pos-categories__empty"><strong>{categories.length ? 'No categories found' : 'No categories yet'}</strong><p>{categories.length ? 'Try another search or change the status filter.' : 'Add the first category for this company.'}</p></div> : null}
      </div>
      <footer className="pos-categories__panel-footer"><span>Showing <strong>{visibleRows.length}</strong> of <strong>{categories.length}</strong> categories</span><span>Company category catalog</span></footer>
    </TablePanel>

    {dialogOpen ? <div className="pos-categories__scrim" onMouseDown={event => { if (event.target === event.currentTarget) closeDialog() }}>
      <section className="pos-categories__dialog" role="dialog" aria-modal="true" aria-labelledby="category-dialog-title" aria-busy={saving}>
        <header><div><span className="pos-categories__dialog-icon">▦</span><div><h2 id="category-dialog-title">{editingId ? 'Edit category' : 'New category'}</h2><p>{editingId ? 'Update this category in the selected company.' : 'Add a category to the selected company.'}</p></div></div><button type="button" disabled={saving} aria-label="Close dialog" onClick={closeDialog}><IconX /></button></header>
        <form onSubmit={saveCategory}>
          {formError ? <p className="pos-categories__error" role="alert">{formError}</p> : null}
          <label className="pos-categories__field"><span>Category name <b>*</b></span><TextField autoFocus required maxLength={editingId ? 50 : 150} disabled={saving} value={name} onChange={event => setName(event.target.value)} placeholder="e.g. Seasonal drinks" /></label>
          <label className="pos-categories__field"><span>Category code <b>*</b></span><TextField required maxLength={50} disabled={saving} value={code} onChange={event => setCode(event.target.value)} placeholder="e.g. BEV-010" /></label>
          <label className="pos-categories__field"><span>Item prefix <small>Optional</small></span><TextField maxLength={12} disabled={saving} value={itemPrefix} onChange={event => setItemPrefix(event.target.value)} placeholder="e.g. BEV" /></label>
          <label className="pos-categories__field"><span>Parent category <small>Optional</small></span><select disabled={saving} value={parentId} onChange={event => setParentId(event.target.value)}><option value="">None — top-level category</option>{parentOptions.map(({ category, depth }) => <option key={category.id} value={category.id}>{'— '.repeat(depth)}{category.name}</option>)}</select></label>
          <label className="pos-categories__field"><span>Description <small>Optional</small></span><textarea rows={3} maxLength={10000} disabled={saving} value={description} onChange={event => setDescription(event.target.value)} placeholder="What products belong in this category?" /></label>
          {editingId ? <label className="pos-categories__field"><span>Status</span><select disabled={saving} value={categoryStatus} onChange={event => setCategoryStatus(event.target.value as CategoryResponse['status'])}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label> : null}
          <div className="pos-categories__dialog-actions"><Button variant="secondary" disabled={saving} onClick={closeDialog}>Cancel</Button><Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save category'}</Button></div>
        </form>
      </section>
    </div> : null}
  </main>
}
