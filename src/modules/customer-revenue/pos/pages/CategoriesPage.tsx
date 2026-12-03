import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { IconButton } from '@/components/ui/IconButton'
import { TextField } from '@/components/ui/TextField'
import { SearchField } from '@/components/ui/SearchField'
import { SelectField } from '@/components/ui/SelectField'
import { TablePanel } from '@/components/ui/TablePanel'
import { TablePagination } from '@/components/ui/TablePagination'
import { useTablePagination } from '@/components/ui/useTablePagination'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { ColumnFilter } from '@/components/ui/ColumnFilter'
import { IconPlus, IconPencil, IconTrash, IconX, IconRefresh } from '@/components/icons/Icons'
import { useCompanyStore } from '@/stores/companyStore'
import { ApiError } from '@/services/httpClient'
import { createCategory, deleteCategory, fetchCategories, reorderCategories, updateCategory, type CategoryResponse } from '../services/categoryService'
import { canMoveCategory, projectCategoryDrop, getReorderedSiblingIds, type CategoryDrop } from '../services/categoryOrdering'
import './CategoriesPage.css'
import './PosDirectory.css'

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
  const [validationAttempted, setValidationAttempted] = useState(false)
  const [conflictingCode, setConflictingCode] = useState('')
  const normalizedCode = code.trim().toLowerCase()
  const duplicateCode = Boolean(normalizedCode) && (conflictingCode === normalizedCode
    || categories.some(category => category.id !== editingId && category.code.trim().toLowerCase() === normalizedCode))
  const nameError = validationAttempted && !name.trim() ? 'Category name is required.' : ''
  const codeError = validationAttempted ? !code.trim() ? 'Category code is required.' : duplicateCode ? 'Category code is already in use.' : '' : ''
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [ordering, setOrdering] = useState(false)
  const [orderError, setOrderError] = useState('')
  const [orderMessage, setOrderMessage] = useState('')
  const [statusError, setStatusError] = useState('')
  const [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null)
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<CategoryDrop | null>(null)
  const requests = useRef<AbortController | null>(null)
  const saveInProgress = useRef(false)
  const deleteInProgress = useRef(false)
  const orderInProgress = useRef(false)
  const draggedCategory = useRef<string | null>(null)
  const dragOrigin = useRef({ x: 0, depth: 0, indent: 32 })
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
      setOrderError('')
      setStatusError('')
      setOrderMessage('')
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

  useEffect(() => {
    if (!draggedId) return
    const cancelDrag = (event: KeyboardEvent) => { if (event.key === 'Escape') clearDrag() }
    document.addEventListener('keydown', cancelDrag)
    return () => document.removeEventListener('keydown', cancelDrag)
  }, [draggedId])

  const orderedCategories = useMemo(() => [...categories].sort((a, b) => a.displayOrder - b.displayOrder || Number(a.id) - Number(b.id)), [categories])
  const visibleRows = useMemo(() => buildVisibleRows(orderedCategories, query, status, expandedIds), [orderedCategories, query, status, expandedIds])
  const categoryPages = useTablePagination(visibleRows, loading, `${query}\u0000${status}\u0000${[...expandedIds].sort().join(',')}`)
  const unavailableParentIds = useMemo(() => editingId ? getBranchIds(editingId, categories) : new Set<string>(), [editingId, categories])
  const parentOptions = useMemo(() => buildVisibleRows(orderedCategories, '', 'all', new Set(categories.map(category => category.id)))
    .filter(({ category }) => !unavailableParentIds.has(category.id)), [orderedCategories, categories, unavailableParentIds])
  const activeCount = categories.filter(category => category.status === 'active').length
  const editingHasChildren = Boolean(editingId && categories.some(category => category.parentId === editingId))
  const categoryStatusError = validationAttempted && editingHasChildren && categoryStatus === 'INACTIVE'
    ? 'Move or delete the subcategories before making this category inactive.' : ''
  const deleteHasChildren = Boolean(deleteTarget && categories.some(category => category.parentId === deleteTarget.id))
  const deleteIsInactive = Boolean(deleteTarget && categories.find(category => category.id === deleteTarget.id)?.status === 'inactive')
  const mutationBusy = saving || deleting || ordering
  const canReorder = !mutationBusy && !dialogOpen && !deleteTarget && !query.trim() && status === 'all' && !orderError
  const canDrag = canReorder
  const dropParent = categories.find(category => category.id === dropTarget?.parentId)
  const dropAnchor = categories.find(category => category.id === dropTarget?.position?.targetId)
  const dropLabel = dropTarget ? `${dropTarget.position ? `${dropTarget.position.placement === 'before' ? 'Before' : 'After'} ${dropAnchor?.name}` : 'At end'} · ${dropParent ? `Under ${dropParent.name}` : 'Top level'}` : ''

  function projectDrag(event: DragEvent<HTMLElement>, overId: string | null): CategoryDrop | null {
    if (!canDrag || !draggedCategory.current || orderInProgress.current || saveInProgress.current || deleteInProgress.current) return null
    const bounds = event.currentTarget.getBoundingClientRect()
    const projected = projectCategoryDrop(categories, visibleRows.map(({ category, depth }) => ({ ...category, depth })),
      draggedCategory.current, overId ?? categoryPages.rows.at(-1)?.category.id ?? null, overId === null || event.clientY >= bounds.top + bounds.height / 2,
      dragOrigin.current.depth + Math.round((event.clientX - dragOrigin.current.x) / dragOrigin.current.indent))
    if (projected && !categoryPages.rows.some(row => row.category.id === projected.rowId)) {
      const last = categoryPages.rows.at(-1)
      return last ? { ...projected, rowId: last.category.id, edge: 'after' } : null
    }
    return projected
  }

  function previewDrop(event: DragEvent<HTMLElement>, overId: string | null) {
    const projected = projectDrag(event, overId)
    event.dataTransfer.dropEffect = projected ? 'move' : 'none'
    setDropTarget(projected)
    if (projected) event.preventDefault()
  }

  async function applyDrop(event: DragEvent<HTMLElement>, overId: string | null) {
    event.preventDefault()
    const projected = projectDrag(event, overId)
    const sourceId = draggedCategory.current
    clearDrag()
    if (!sourceId || !projected) return
    const source = categories.find(category => category.id === sourceId)
    if (source?.parentId !== projected.parentId) await moveCategory(sourceId, projected.parentId, projected.position)
    else if (projected.position) await saveOrder(sourceId, projected.position.targetId, projected.position.placement)
  }

  function clearDrag() {
    draggedCategory.current = null
    setDraggedId(null)
    setDropTarget(null)
  }

  async function saveOrder(sourceId: string, targetId: string, placement: 'before' | 'after') {
    const controller = requests.current
    if (!controller || controller.signal.aborted || !canReorder || orderInProgress.current || saveInProgress.current || deleteInProgress.current) return
    const orderedIds = getReorderedSiblingIds(categories, sourceId, targetId, placement)
    const source = categories.find(category => category.id === sourceId)
    if (!orderedIds || !source) return
    orderInProgress.current = true
    setOrdering(true)
    setOrderError('')
    setOrderMessage('Saving category order…')
    clearDrag()
    try {
      const result = await reorderCategories(companyId, {
        parentId: source.parentId === null ? null : Number(source.parentId),
        orderedIds: orderedIds.map(Number),
      }, controller.signal)
      if (controller.signal.aborted) return
      if (!Array.isArray(result) || result.some(category => String(category.companyId) !== companyId)) {
        throw new Error('Invalid category response.')
      }
      setCategories(result.map(toCategory))
      setOrderMessage('Category order saved.')
    } catch (error) {
      if (controller.signal.aborted) return
      setOrderMessage('')
      setOrderError(error instanceof ApiError && error.status === 409
        ? 'The category list changed. Refresh before reordering again.'
        : 'Could not confirm the category order. Refresh the list before trying again.')
    } finally {
      orderInProgress.current = false
      if (!controller.signal.aborted) setOrdering(false)
    }
  }

  async function moveCategory(sourceId: string, newParentId: string | null, position?: { targetId: string; placement: 'before' | 'after' }) {
    const controller = requests.current
    if (!controller || controller.signal.aborted || !canReorder || orderInProgress.current || saveInProgress.current || deleteInProgress.current) return
    const source = categories.find(category => category.id === sourceId)
    if (!source || !canMoveCategory(categories, sourceId, newParentId)) return
    // The existing update endpoint limits names to 50 characters, unlike create.
    if (source.name.length > 50) {
      setOrderError('This category’s name exceeds the update API’s 50-character limit. Shorten it using Edit, then refresh before moving it.')
      clearDrag()
      return
    }
    orderInProgress.current = true
    setOrdering(true)
    setOrderError('')
    setOrderMessage('Moving category…')
    clearDrag()
    let parentSaved = false
    try {
      const result = await updateCategory(companyId, sourceId, {
        code: source.code,
        name: source.name,
        description: source.description || null,
        itemPrefix: source.itemPrefix || null,
        status: source.status === 'active' ? 'ACTIVE' : 'INACTIVE',
        parentId: newParentId === null ? null : Number(newParentId),
      }, controller.signal)
      if (controller.signal.aborted) return
      if (String(result.companyId) !== companyId || String(result.id) !== sourceId
        || (result.parentId === null ? null : String(result.parentId)) !== newParentId) {
        throw new Error('Invalid category response.')
      }
      const saved = toCategory(result)
      setCategories(current => current.map(category => category.id === sourceId ? saved : category))
      parentSaved = true
      setExpandedIds(current => { const next = new Set(current); if (newParentId) next.add(newParentId); return next })
      if (position) {
        // Moving between parents and ordering use separate existing endpoints.
        const latest = await fetchCategories(companyId, controller.signal)
        if (controller.signal.aborted) return
        if (!Array.isArray(latest) || latest.some(category => String(category.companyId) !== companyId)) throw new Error('Invalid category response.')
        const rows = latest.map(toCategory)
        setCategories(rows)
        const moved = rows.find(category => category.id === sourceId)
        const target = rows.find(category => category.id === position.targetId)
        if (!moved || !target || moved.parentId !== newParentId || target.parentId !== newParentId) throw new Error('The category list changed.')
        const orderedIds = getReorderedSiblingIds(rows, sourceId, position.targetId, position.placement)
        if (orderedIds) {
          const ordered = await reorderCategories(companyId, { parentId: newParentId === null ? null : Number(newParentId), orderedIds: orderedIds.map(Number) }, controller.signal)
          if (controller.signal.aborted) return
          if (!Array.isArray(ordered) || ordered.some(category => String(category.companyId) !== companyId)) throw new Error('Invalid category response.')
          setCategories(ordered.map(toCategory))
        }
      }
      setOrderMessage(position ? 'Category placement saved.' : newParentId === null ? 'Category moved to the top level.' : 'Category moved into its new parent.')
    } catch (error) {
      if (controller.signal.aborted) return
      setOrderMessage('')
      setOrderError(parentSaved
        ? 'The new parent was saved, but the final position could not be confirmed. Refresh the list before trying again.'
        : error instanceof ApiError && (error.status === 400 || error.status === 409)
        ? 'The move was rejected. The parent may have changed or would create a circular relationship. Refresh before trying again.'
        : 'Could not confirm the category move. Refresh the list before trying again.')
    } finally {
      orderInProgress.current = false
      if (!controller.signal.aborted) setOrdering(false)
    }
  }

  async function toggleCategoryStatus(category: Category) {
    const controller = requests.current
    if (!controller || controller.signal.aborted || dialogOpen || deleteTarget || statusError
      || saveInProgress.current || deleteInProgress.current || orderInProgress.current) return
    if (category.status === 'active' && categories.some(child => child.parentId === category.id)) return
    if (category.name.length > 50) {
      setStatusError('The update API limits category names to 50 characters. Shorten this name using Edit, then refresh before changing its status.')
      return
    }
    const nextStatus = category.status === 'active' ? 'INACTIVE' : 'ACTIVE'
    saveInProgress.current = true
    setSaving(true)
    setStatusUpdatingId(category.id)
    setStatusError('')
    try {
      const result = await updateCategory(companyId, category.id, {
        name: category.name,
        code: category.code,
        description: category.description || null,
        itemPrefix: category.itemPrefix || null,
        parentId: category.parentId === null ? null : Number(category.parentId),
        status: nextStatus,
      }, controller.signal)
      if (controller.signal.aborted) return
      if (String(result.companyId) !== companyId || String(result.id) !== category.id || result.status !== nextStatus) {
        throw new Error('Invalid category response.')
      }
      const saved = toCategory(result)
      setCategories(current => current.map(item => item.id === saved.id ? saved : item))
      setOrderMessage(`${saved.name} is now ${saved.status}.`)
    } catch (error) {
      if (controller.signal.aborted) return
      setStatusError(error instanceof ApiError && error.status === 404
        ? 'The category or company is no longer available. Refresh the list.'
        : 'Could not confirm the status change. Refresh the list before trying again.')
    } finally {
      saveInProgress.current = false
      if (!controller.signal.aborted) {
        setSaving(false)
        setStatusUpdatingId(null)
      }
    }
  }

  function openDelete(category: Category) {
    if (category.status !== 'inactive' || statusError || saveInProgress.current || deleteInProgress.current || orderInProgress.current) return
    setDeleteError('')
    setDeleteTarget(category)
  }

  function closeDelete() {
    if (deleteInProgress.current) return
    setDeleteTarget(null)
    setDeleteError('')
  }

  async function confirmDelete() {
    const controller = requests.current
    if (!deleteTarget || !controller || controller.signal.aborted || deleteInProgress.current || saveInProgress.current || orderInProgress.current) return
    if (!deleteIsInactive || statusError) {
      setDeleteError('Only inactive categories can be deleted. Cancel and refresh the list.')
      return
    }
    if (deleteHasChildren) {
      setDeleteError('Move or delete the subcategories before deleting this category.')
      return
    }
    const targetId = deleteTarget.id
    deleteInProgress.current = true
    setDeleting(true)
    setDeleteError('')
    try {
      await deleteCategory(companyId, targetId, controller.signal)
      if (controller.signal.aborted) return
      setCategories(current => current.filter(category => category.id !== targetId))
      setExpandedIds(current => { const next = new Set(current); next.delete(targetId); return next })
      setDeleteTarget(null)
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.status === 409) {
        setDeleteError('This category has subcategories or is referenced by other records. Move or remove those references before deleting it.')
      } else if (error instanceof ApiError && error.status === 404) {
        setDeleteError('The category or company is no longer available. Cancel and refresh the list.')
      } else {
        setDeleteError('Could not confirm deletion. Cancel and refresh the list before trying again.')
      }
    } finally {
      deleteInProgress.current = false
      if (!controller.signal.aborted) setDeleting(false)
    }
  }

  function openCreate() {
    if (orderInProgress.current || deleteInProgress.current || saveInProgress.current) return
    dialogTrigger.current = addButton.current
    setEditingId(null)
    setCategoryStatus('ACTIVE')
    setName('')
    setCode('')
    setItemPrefix('')
    setDescription('')
    setParentId('')
    setFormError('')
    setValidationAttempted(false)
    setConflictingCode('')
    setDialogOpen(true)
  }

  function openEdit(category: Category, trigger: HTMLButtonElement) {
    if (orderInProgress.current || deleteInProgress.current || saveInProgress.current) return
    dialogTrigger.current = trigger
    setEditingId(category.id)
    setCategoryStatus(category.status === 'active' ? 'ACTIVE' : 'INACTIVE')
    setName(category.name)
    setCode(category.code)
    setItemPrefix(category.itemPrefix)
    setDescription(category.description)
    setParentId(category.parentId ?? '')
    setFormError('')
    setValidationAttempted(false)
    setConflictingCode('')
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
    if (saveInProgress.current || orderInProgress.current || deleteInProgress.current || !controller || controller.signal.aborted) return
    setValidationAttempted(true)
    if (!name.trim() || !code.trim() || duplicateCode) {
      setFormError('')
      event.currentTarget.querySelector<HTMLInputElement>(!name.trim() ? '#pos-category-name' : '#pos-category-code')?.focus()
      return
    }
    if (editingHasChildren && categoryStatus === 'INACTIVE') {
      setFormError('')
      event.currentTarget.querySelector<HTMLButtonElement>('#pos-category-form-status')?.focus()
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
      categoryPages.pagination.onPageChange(1)
      setDialogOpen(false)
      dialogTrigger.current?.focus()
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.status === 409) {
        try {
          const latest = await fetchCategories(companyId, controller.signal)
          if (controller.signal.aborted) return
          if (latest.some(category => String(category.companyId) === companyId && String(category.id) !== editingId && category.code.trim().toLowerCase() === normalizedCode)) {
            setConflictingCode(normalizedCode)
            setFormError('')
          } else setFormError('The category changed or conflicts with existing data. Check its code and parent, then try again.')
        } catch {
          if (!controller.signal.aborted) setFormError('Could not check the conflicting category. Close and refresh the list.')
        }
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
        search={<SearchField value={query} onChange={event => setQuery(event.target.value)} placeholder="Search categories" aria-label="Search categories" />}

        actions={<>{ordering ? <span className="pos-categories__saving-indicator" aria-hidden="true" /> : null}<IconButton label="Refresh categories" className="pos-categories__refresh" disabled={mutationBusy} onClick={() => setReload(value => value + 1)}><IconRefresh /></IconButton><Button ref={addButton} disabled={mutationBusy} onClick={openCreate}><IconPlus /> Add category</Button></>}
      />
      {draggedId ? <p className="sr-only" role="status">{dropLabel}</p> : null}
      {orderMessage ? <p className="sr-only" role="status">{orderMessage}</p> : null}
      {orderError ? <p className="pos-categories__drag-error" role="alert">{orderError}</p> : null}
      {statusError ? <p className="pos-categories__drag-error" role="alert">{statusError}</p> : null}
      <div ref={categoryPages.tableRef} className="pos-categories__table-wrap">
        <table className="pos-categories__table">
          <thead><tr><th scope="col">Category</th><th scope="col">Category code</th><th scope="col">Category description</th><th scope="col">Item prefix</th><th scope="col">Products</th><th scope="col"><span className="ui-column-heading">Status<ColumnFilter id="pos-category-status" label="Filter categories by status" value={status} onChange={value => setStatus(value as typeof status)} options={[{ value: 'all', label: 'All statuses' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} /></span></th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{categoryPages.rows.map(({ category, depth, hasChildren }) => <tr
            key={category.id}
            className={[draggedId === category.id ? 'pos-categories__row--dragging' : '', dropTarget?.rowId === category.id ? `pos-categories__row--drop-${dropTarget.edge}` : '', dropTarget?.parentId === category.id ? 'pos-categories__row--drop-parent' : ''].filter(Boolean).join(' ')}
            style={dropTarget?.rowId === category.id ? { '--drop-depth': dropTarget.depth } as CSSProperties : undefined}
            onDragOver={event => previewDrop(event, category.id)}
            onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropTarget(null) }}
            onDrop={event => void applyDrop(event, category.id)}
          >
            <td>
              {dropTarget?.rowId === category.id ? <span aria-hidden="true" className="pos-categories__drop-marker" /> : null}
              <div className="pos-categories__category" style={{ '--category-depth': depth } as CSSProperties}>
              <button type="button" className="pos-categories__drag-handle" disabled={!canDrag} draggable={canDrag}
                aria-label={`Reorder ${category.name}`} title="Reorder"
                onDragStart={event => {
                  if (!canDrag || orderInProgress.current) { event.preventDefault(); return }
                  draggedCategory.current = category.id
                  dragOrigin.current = { x: event.clientX, depth, indent: parseFloat(getComputedStyle(document.documentElement).fontSize) * 2 }
                  setDraggedId(category.id)
                  setOrderMessage('')
                  event.dataTransfer.setData('text/plain', category.id)
                  event.dataTransfer.effectAllowed = 'move'
                }} onDragEnd={clearDrag}>
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
                  <circle cx="8" cy="5" r="1.6" /><circle cx="16" cy="5" r="1.6" />
                  <circle cx="8" cy="12" r="1.6" /><circle cx="16" cy="12" r="1.6" />
                  <circle cx="8" cy="19" r="1.6" /><circle cx="16" cy="19" r="1.6" />
                </svg>
              </button>
              {hasChildren ? <button type="button" className={`pos-categories__tree-toggle${expandedIds.has(category.id) || query || status !== 'all' ? ' is-expanded' : ''}`} aria-expanded={Boolean(expandedIds.has(category.id) || query || status !== 'all')} aria-label={`${expandedIds.has(category.id) ? 'Collapse' : 'Expand'} ${category.name}`} onClick={() => setExpandedIds(current => { const next = new Set(current); if (next.has(category.id)) next.delete(category.id); else next.add(category.id); return next })}>›</button> : <span className="pos-categories__tree-spacer" />}
              <span className="pos-categories__category-icon" aria-hidden="true">🏷️</span><span><strong>{category.name}</strong><small><em className="pos-categories__level">{depth === 0 ? 'Parent' : depth === 1 ? 'Child' : `Level ${depth + 1}`}</em></small></span>
            </div></td>
            <td><span className="pos-categories__code">{category.code}</span></td>
            <td className="pos-categories__description">{category.description || '—'}</td>
            <td>{category.itemPrefix ? <span className="pos-categories__code">{category.itemPrefix}</span> : '—'}</td>
            <td><span title="Item counts are not available yet">—</span></td>
            <td><button type="button" role="switch" aria-label={`${category.name} active`} aria-checked={category.status === 'active'} aria-busy={statusUpdatingId === category.id}
              className={`pos-categories__status pos-categories__status--${category.status}`} disabled={mutationBusy || dialogOpen || Boolean(deleteTarget) || Boolean(statusError) || (hasChildren && category.status === 'active')}
              title={hasChildren && category.status === 'active' ? 'Move or delete subcategories before making this category inactive.' : undefined}
              onClick={() => void toggleCategoryStatus(category)}>
              {statusUpdatingId === category.id ? <span className="pos-categories__status-progress" aria-hidden="true" /> : null}
              {category.status === 'active' ? 'Active' : 'Inactive'}
            </button></td>
            <td><div className="pos-categories__actions">
              {category.status === 'active' ? <button type="button" disabled={mutationBusy} aria-label={`Edit ${category.name}`} onClick={event => openEdit(category, event.currentTarget)}><IconPencil /></button> : null}
              {category.status === 'inactive' ? <button type="button" className="pos-categories__action--danger" disabled={mutationBusy || Boolean(statusError)} aria-label={`Delete ${category.name}`} onClick={() => openDelete(category)}><IconTrash /></button> : null}
            </div></td>
          </tr>)}</tbody>
        </table>
        {draggedId ? <div className="pos-categories__end-drop" aria-label="End of category list" onDragOver={event => previewDrop(event, null)} onDrop={event => void applyDrop(event, null)} /> : null}
        {visibleRows.length === 0 ? <div className="pos-categories__empty"><strong>{categories.length ? 'No categories found' : 'No categories yet'}</strong><p>{categories.length ? 'Try another search or change the status filter.' : 'Add the first category for this company.'}</p></div> : null}
      </div>
      <div className="pos-pagination" inert={mutationBusy || Boolean(draggedId) || dialogOpen || Boolean(deleteTarget)}><TablePagination id="pos-category-page-size" {...categoryPages.pagination} pagesLabel="Category pages" menuPortal /></div>
    </TablePanel>

    <ConfirmDialog
      className="pos-categories__delete-dialog"
      open={deleteTarget !== null}
      variant="deletion"
      title="Delete category?"
      description={<p>Permanently delete <strong>{deleteTarget?.name}</strong> ({deleteTarget?.code}) from this company? This cannot be undone.</p>}
      warning={deleteHasChildren ? 'This category has subcategories, including any inactive ones. Move or delete them first.' : undefined}
      error={deleteError}
      confirmLabel="Delete category"
      cancelLabel="Cancel"
      busyLabel="Deleting…"
      busy={deleting}
      confirmDisabled={deleteHasChildren || !deleteIsInactive || Boolean(statusError)}
      onConfirm={confirmDelete}
      onCancel={closeDelete}
    />

    {dialogOpen ? <div className="pos-categories__scrim" onMouseDown={event => { if (event.target === event.currentTarget) closeDialog() }}>
      <section className="pos-categories__dialog" role="dialog" aria-modal="true" aria-labelledby="category-dialog-title" aria-busy={saving}>
        <header><div><span className="pos-categories__dialog-icon">▦</span><div><h2 id="category-dialog-title">{editingId ? 'Edit category' : 'New category'}</h2><p>{editingId ? 'Update this category in the selected company.' : 'Add a category to the selected company.'}</p></div></div><button type="button" disabled={saving} aria-label="Close dialog" onClick={closeDialog}><IconX /></button></header>
        <form noValidate onSubmit={saveCategory}>
          {formError ? <p className="pos-categories__error" role="alert">{formError}</p> : null}
          <label className="pos-categories__field"><span>Category name <b>*</b></span><TextField id="pos-category-name" autoFocus required maxLength={editingId ? 50 : 150} disabled={saving} value={name} hasError={Boolean(nameError)} aria-invalid={Boolean(nameError)} aria-describedby={nameError ? 'pos-category-name-error' : undefined} onChange={event => setName(event.target.value)} placeholder="e.g. Seasonal drinks" />{nameError ? <small id="pos-category-name-error" className="pos-categories__field-error" role="alert">{nameError}</small> : null}</label>
          <label className="pos-categories__field"><span>Category code <b>*</b></span><TextField id="pos-category-code" required maxLength={50} disabled={saving} value={code} hasError={Boolean(codeError)} aria-invalid={Boolean(codeError)} aria-describedby={codeError ? 'pos-category-code-error' : undefined} onChange={event => { setCode(event.target.value); setConflictingCode('') }} placeholder="e.g. BEV-010" />{codeError ? <small id="pos-category-code-error" className="pos-categories__field-error" role="alert">{codeError}</small> : null}</label>
          <label className="pos-categories__field"><span>Item prefix <small>Optional</small></span><TextField maxLength={12} disabled={saving} value={itemPrefix} onChange={event => setItemPrefix(event.target.value)} placeholder="e.g. BEV" /></label>
          <div className="pos-categories__field"><label htmlFor="pos-category-parent">Parent category <small>Optional</small></label><SelectField id="pos-category-parent" label="Parent category" disabled={saving} value={parentId} onChange={setParentId} options={[{ value: '', label: 'None — top-level category' }, ...parentOptions.map(({ category, depth }) => ({ value: category.id, label: `${'— '.repeat(depth)}${category.name}` }))]} /></div>
          <label className="pos-categories__field"><span>Description <small>Optional</small></span><textarea rows={3} maxLength={10000} disabled={saving} value={description} onChange={event => setDescription(event.target.value)} placeholder="What products belong in this category?" /></label>
          {editingId ? <div className="pos-categories__field"><label htmlFor="pos-category-form-status">Status</label><SelectField id="pos-category-form-status" label="Status" title={editingHasChildren ? 'Move or delete subcategories before making this category inactive.' : undefined} aria-invalid={Boolean(categoryStatusError)} aria-describedby={categoryStatusError ? 'pos-category-status-error' : undefined} disabled={saving} value={categoryStatus} onChange={value => setCategoryStatus(value as CategoryResponse['status'])} options={[{ value: 'ACTIVE', label: 'Active' }, { value: 'INACTIVE', label: 'Inactive', disabled: editingHasChildren }]} />{categoryStatusError ? <small id="pos-category-status-error" className="pos-categories__field-error" role="alert">{categoryStatusError}</small> : null}</div> : null}
          <div className="pos-categories__dialog-actions"><Button variant="secondary" disabled={saving} onClick={closeDialog}>Cancel</Button><Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save category'}</Button></div>
        </form>
      </section>
    </div> : null}
  </main>
}
