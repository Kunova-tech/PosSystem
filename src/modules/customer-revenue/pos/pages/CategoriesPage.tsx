import { StatusButton } from '@/components/ui/StatusButton'
import { PosDirectoryState } from '../components/PosDirectoryState'
import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/TextField'
import { SearchField } from '@/components/ui/SearchField'
import { SelectField } from '@/components/ui/SelectField'
import { TablePanel } from '@/components/ui/TablePanel'
import { TablePagination } from '@/components/ui/TablePagination'
import { useTablePagination } from '@/components/ui/useTablePagination'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { ColumnFilter } from '@/components/ui/ColumnFilter'
import { IconPlus, IconPencil, IconTrash, IconX, IconEye, IconFolder } from '@/components/icons/Icons'
import { PosDetailsDialog } from '../components/PosDetailsDialog'
import { usePosCatalog } from '../hooks/usePosCatalog'
import { posOwnerKey, type PosCatalogContext } from '../services/posCatalogService'
import { ApiError } from '@/services/httpClient'
import { useCodeGeneration } from '../hooks/useCodeGeneration'
import { generateCategoryCode } from '../services/codeGenerationService'
import { categoryImagePath, createCategory, deleteCategory, fetchCategories, reorderCategories, removeCategoryImage, saveCategoryImage, updateCategory, type CategoryResponse } from '../services/categoryService'
import { canMoveCategory, isActiveCategoryParent, projectCategoryDrop, getReorderedSiblingIds, type CategoryDrop } from '../services/categoryOrdering'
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
  const { t } = useTranslation()
  const { catalog, loading, error, retry } = usePosCatalog()
  if (loading) {
    return <main className="pos-categories"><div className="pos-categories__empty" role="status">{t('pos.loadingPosCatalog')}</div></main>
  }
  if (error) {
    return <main className="pos-categories"><div className="pos-categories__empty"><p role="alert">{t('pos.couldNotLoadPosCatalog')}</p><Button onClick={retry}>{t('pos.retry')}</Button></div></main>
  }
  if (!catalog) {
    return <main className="pos-categories"><div className="pos-categories__empty"><strong>{t('pos.selectCompanyOrGroup')}</strong><p>{t('pos.chooseOwnerForCategories')}</p></div></main>
  }
  // Clear forms and rows before showing another owner's catalog.
  return <CatalogCategoriesPage key={`${posOwnerKey(catalog)}:${catalog.catalogId}`} catalog={catalog} />
}

function SavedCategoryImage({ src, alt }: { src: string; alt: string }) {
  const [unavailable, setUnavailable] = useState(false)
  return <div className="pos-category-detail__picture">
    {unavailable ? <IconFolder aria-hidden="true" /> : <img src={src} alt={alt} onError={() => setUnavailable(true)} />}
  </div>
}

function CatalogCategoriesPage({ catalog }: { catalog: PosCatalogContext }) {
  const { t } = useTranslation()
  const codeGeneration = useCodeGeneration()
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reload, setReload] = useState(0)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'all' | Category['status']>('all')
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set())
  const [dialogOpen, setDialogOpen] = useState(false)
  const [viewingCategory, setViewingCategory] = useState<Category | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [categoryStatus, setCategoryStatus] = useState<CategoryResponse['status']>('ACTIVE')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [itemPrefix, setItemPrefix] = useState('')
  const [description, setDescription] = useState('')
  const [parentId, setParentId] = useState('')
  const [formError, setFormError] = useState('')
  const [removePhoto, setRemovePhoto] = useState(false)
  const [categoryImage, setCategoryImage] = useState<File | null>(null)
  const [categoryImagePreview, setCategoryImagePreview] = useState<string>()
  const [pendingImageCategoryId, setPendingImageCategoryId] = useState<string | null>(null)
  const [validationAttempted, setValidationAttempted] = useState(false)
  const [conflictingCode, setConflictingCode] = useState('')
  const normalizedCode = code.trim().toLowerCase()
  const duplicateCode = Boolean(normalizedCode) && (conflictingCode === normalizedCode
    || categories.some(category => category.id !== editingId && category.code.trim().toLowerCase() === normalizedCode))
  const nameError = validationAttempted && !name.trim() ? 'pos.categoryNameIsRequired' : ''
  const codeError = codeGeneration.error || (validationAttempted ? !code.trim() ? 'pos.categoryCodeIsRequired' : duplicateCode ? 'pos.categoryCodeIsAlreadyInUse' : '' : '')
  const parentError = validationAttempted && !isActiveCategoryParent(categories, parentId || null)
    ? 'pos.activeParentRequired' : ''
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
    if (!categoryImage) {
      setCategoryImagePreview(undefined)
      return
    }
    const url = URL.createObjectURL(categoryImage)
    setCategoryImagePreview(url)
    return () => URL.revokeObjectURL(url)
  }, [categoryImage])

  useEffect(() => {
    const controller = new AbortController()
    requests.current = controller
    setLoading(true)
    setLoadError('')
    void fetchCategories(catalog, controller.signal).then(result => {
      if (controller.signal.aborted) return
      if (!Array.isArray(result) || result.some(item => item.catalogId !== catalog.catalogId)) {
        throw new Error('pos.couldNotLoadTheSelectedCompanySCategories')
      }
      const rows = result.map(toCategory)
      setCategories(rows)
      setOrderError('')
      setStatusError('')
      setOrderMessage('')
      setExpandedIds(new Set(rows.map(category => category.id)))
    }).catch(() => {
      if (!controller.signal.aborted) {
        setLoadError('pos.couldNotLoadCategories')
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [catalog, reload])

  useEffect(() => {
    if (!dialogOpen || saving) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saveInProgress.current) {
        closeDialog()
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
  const editingHasChildren = Boolean(editingId && categories.some(category => category.parentId === editingId))
  const categoryStatusError = validationAttempted && editingHasChildren && categoryStatus === 'INACTIVE'
    ? 'pos.moveOrDeleteTheSubcategoriesBeforeMakingThisCategoryInactive' : ''
  const deleteHasChildren = Boolean(deleteTarget && categories.some(category => category.parentId === deleteTarget.id))
  const deleteIsInactive = Boolean(deleteTarget && categories.find(category => category.id === deleteTarget.id)?.status === 'inactive')
  const mutationBusy = saving || deleting || ordering || codeGeneration.generating
  const canReorder = !mutationBusy && !dialogOpen && !viewingCategory && !deleteTarget && !query.trim() && status === 'all' && !orderError
  const canDrag = canReorder
  const dropParent = categories.find(category => category.id === dropTarget?.parentId)
  const dropAnchor = categories.find(category => category.id === dropTarget?.position?.targetId)
  const dropLabel = dropTarget ? `${dropTarget.position ? `${dropTarget.position.placement === 'before' ? t('pos.before') : t('pos.after')} ${dropAnchor?.name}` : t('pos.atEnd')} · ${dropParent ? t('pos.underName', { name: dropParent.name }) : t('pos.topLevel')}` : ''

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
    setOrderMessage('pos.savingCategoryOrder')
    clearDrag()
    try {
      const result = await reorderCategories(catalog, {
        parentId: source.parentId === null ? null : Number(source.parentId),
        orderedIds: orderedIds.map(Number),
      }, controller.signal)
      if (controller.signal.aborted) return
      if (!Array.isArray(result) || result.some(category => category.catalogId !== catalog.catalogId)) {
        throw new Error('pos.invalidCategoryResponse')
      }
      setCategories(result.map(toCategory))
      setOrderMessage('pos.categoryOrderSaved')
    } catch (error) {
      if (controller.signal.aborted) return
      setOrderMessage('')
      setOrderError(error instanceof ApiError && error.status === 409
        ? 'pos.theCategoryListChangedRefreshBeforeReorderingAgain'
        : 'pos.couldNotConfirmTheCategoryOrderRefreshTheListBeforeTryingAgain')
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
    orderInProgress.current = true
    setOrdering(true)
    setOrderError('')
    setOrderMessage('pos.movingCategory')
    clearDrag()
    let parentSaved = false
    try {
      const result = await updateCategory(catalog, sourceId, {
        code: source.code,
        name: source.name,
        description: source.description || null,
        itemPrefix: source.itemPrefix || null,
        status: source.status === 'active' ? 'ACTIVE' : 'INACTIVE',
        parentId: newParentId === null ? null : Number(newParentId),
      }, controller.signal)
      if (controller.signal.aborted) return
      if (result.catalogId !== catalog.catalogId || String(result.id) !== sourceId
        || (result.parentId === null ? null : String(result.parentId)) !== newParentId) {
        throw new Error('pos.invalidCategoryResponse')
      }
      const saved = toCategory(result)
      setCategories(current => current.map(category => category.id === sourceId ? saved : category))
      parentSaved = true
      setExpandedIds(current => { const next = new Set(current); if (newParentId) next.add(newParentId); return next })
      if (position) {
        // Moving between parents and ordering use separate existing endpoints.
        const latest = await fetchCategories(catalog, controller.signal)
        if (controller.signal.aborted) return
        if (!Array.isArray(latest) || latest.some(category => category.catalogId !== catalog.catalogId)) throw new Error('pos.invalidCategoryResponse')
        const rows = latest.map(toCategory)
        setCategories(rows)
        const moved = rows.find(category => category.id === sourceId)
        const target = rows.find(category => category.id === position.targetId)
        if (!moved || !target || moved.parentId !== newParentId || target.parentId !== newParentId) throw new Error('pos.theCategoryListChanged')
        const orderedIds = getReorderedSiblingIds(rows, sourceId, position.targetId, position.placement)
        if (orderedIds) {
          const ordered = await reorderCategories(catalog, { parentId: newParentId === null ? null : Number(newParentId), orderedIds: orderedIds.map(Number) }, controller.signal)
          if (controller.signal.aborted) return
          if (!Array.isArray(ordered) || ordered.some(category => category.catalogId !== catalog.catalogId)) throw new Error('pos.invalidCategoryResponse')
          setCategories(ordered.map(toCategory))
        }
      }
      setOrderMessage(position ? 'pos.categoryPlacementSaved' : newParentId === null ? 'pos.categoryMovedToTheTopLevel' : 'pos.categoryMovedIntoItsNewParent')
    } catch (error) {
      if (controller.signal.aborted) return
      setOrderMessage('')
      setOrderError(parentSaved
        ? 'pos.theNewParentWasSavedButTheFinalPositionCouldNotBeConfirmedRefreshTheListBeforeTryingAgain'
        : error instanceof ApiError && (error.status === 400 || error.status === 409)
        ? 'pos.theMoveWasRejectedTheParentMayHaveChangedOrWouldCreateACircularRelationshipRefreshBeforeTryingAgain'
        : 'pos.couldNotConfirmTheCategoryMoveRefreshTheListBeforeTryingAgain')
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
    const nextStatus = category.status === 'active' ? 'INACTIVE' : 'ACTIVE'
    saveInProgress.current = true
    setSaving(true)
    setStatusUpdatingId(category.id)
    setStatusError('')
    try {
      const result = await updateCategory(catalog, category.id, {
        name: category.name,
        code: category.code,
        description: category.description || null,
        itemPrefix: category.itemPrefix || null,
        parentId: category.parentId === null ? null : Number(category.parentId),
        status: nextStatus,
      }, controller.signal)
      if (controller.signal.aborted) return
      if (result.catalogId !== catalog.catalogId || String(result.id) !== category.id || result.status !== nextStatus) {
        throw new Error('pos.invalidCategoryResponse')
      }
      const saved = toCategory(result)
      setCategories(current => current.map(item => item.id === saved.id ? saved : item))
      setOrderMessage('pos.categoryStatusUpdated')
    } catch (error) {
      if (controller.signal.aborted) return
      setStatusError(error instanceof ApiError && error.status === 404
        ? 'pos.theCategoryOrCompanyIsNoLongerAvailableRefreshTheList'
        : 'pos.couldNotConfirmTheStatusChangeRefreshTheListBeforeTryingAgain')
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
      setDeleteError('pos.onlyInactiveCategoriesCanBeDeletedCancelAndRefreshTheList')
      return
    }
    if (deleteHasChildren) {
      setDeleteError('pos.moveOrDeleteTheSubcategoriesBeforeDeletingThisCategory')
      return
    }
    const targetId = deleteTarget.id
    deleteInProgress.current = true
    setDeleting(true)
    setDeleteError('')
    try {
      await deleteCategory(catalog, targetId, controller.signal)
      if (controller.signal.aborted) return
      setCategories(current => current.filter(category => category.id !== targetId))
      setExpandedIds(current => { const next = new Set(current); next.delete(targetId); return next })
      setDeleteTarget(null)
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.status === 409) {
        setDeleteError('pos.thisCategoryHasSubcategoriesOrIsReferencedByOtherRecordsMoveOrRemoveThoseReferencesBeforeDeletingIt')
      } else if (error instanceof ApiError && error.status === 404) {
        setDeleteError('pos.theCategoryOrCompanyIsNoLongerAvailableCancelAndRefreshTheList')
      } else {
        setDeleteError('pos.couldNotConfirmDeletionCancelAndRefreshTheListBeforeTryingAgain')
      }
    } finally {
      deleteInProgress.current = false
      if (!controller.signal.aborted) setDeleting(false)
    }
  }

  function openView(category: Category, trigger: HTMLButtonElement) {
    if (mutationBusy || dialogOpen || deleteTarget || viewingCategory || orderInProgress.current || deleteInProgress.current || saveInProgress.current) return
    dialogTrigger.current = trigger
    clearDrag()
    setViewingCategory(category)
  }

  function openCreate() {
    if (orderInProgress.current || deleteInProgress.current || saveInProgress.current) return
    dialogTrigger.current = addButton.current
    codeGeneration.cancel()
    setEditingId(null)
    setCategoryStatus('ACTIVE')
    setName('')
    setCode('')
    setItemPrefix('')
    setDescription('')
    setParentId('')
    setFormError('')
    setCategoryImage(null)
    setRemovePhoto(false)
    setPendingImageCategoryId(null)
    setValidationAttempted(false)
    setConflictingCode('')
    setDialogOpen(true)
  }

  function openEdit(category: Category, trigger: HTMLButtonElement) {
    if (orderInProgress.current || deleteInProgress.current || saveInProgress.current) return
    dialogTrigger.current = trigger
    codeGeneration.cancel()
    setEditingId(category.id)
    setCategoryStatus(category.status === 'active' ? 'ACTIVE' : 'INACTIVE')
    setName(category.name)
    setCode(category.code)
    setItemPrefix(category.itemPrefix)
    setDescription(category.description)
    setParentId(category.parentId ?? '')
    setFormError('')
    setCategoryImage(null)
    setRemovePhoto(false)
    setPendingImageCategoryId(null)
    setValidationAttempted(false)
    setConflictingCode('')
    setDialogOpen(true)
  }

  function closeDialog() {
    if (saveInProgress.current) return
    codeGeneration.cancel()
    setDialogOpen(false)
    dialogTrigger.current?.focus()
  }

  const formNeedsReload = [
    'pos.couldNotCheckTheConflictingCategoryCloseAndRefreshTheList',
    'pos.theCategoryOrCompanyIsNoLongerAvailableCloseThisFormAndRefreshTheList',
    'pos.couldNotConfirmTheSaveCloseThisFormAndRefreshTheListBeforeRetrying',
  ].includes(formError)
  const deleteNeedsReload = [
    'pos.onlyInactiveCategoriesCanBeDeletedCancelAndRefreshTheList',
    'pos.theCategoryOrCompanyIsNoLongerAvailableCancelAndRefreshTheList',
    'pos.couldNotConfirmDeletionCancelAndRefreshTheListBeforeTryingAgain',
  ].includes(deleteError)

  function reloadList() {
    if (saveInProgress.current || deleteInProgress.current || orderInProgress.current || loading) return
    codeGeneration.cancel()
    clearDrag()
    setDialogOpen(false)
    setDeleteTarget(null)
    setFormError('')
    setDeleteError('')
    setLoading(true)
    setReload(value => value + 1)
  }

  async function uploadImage(id: string, file: File | null, signal: AbortSignal) {
    try {
      if (file) await saveCategoryImage(catalog, id, file, signal)
      else await removeCategoryImage(catalog, id, signal)
      return !signal.aborted
    } catch {
      if (!signal.aborted) {
        setPendingImageCategoryId(id)
        setFormError(file ? 'pos.categoryImageSaveFailed' : 'pos.imageRemoveFailed')
      }
      return false
    }
  }

  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    const removeAndSave = submitter instanceof HTMLButtonElement && submitter.name === 'imageAction' && submitter.value === 'remove'
    const removingImage = removePhoto || removeAndSave
    const selectedImage = removingImage ? null : categoryImage
    const controller = requests.current
    if (saveInProgress.current || orderInProgress.current || deleteInProgress.current || codeGeneration.generating || !controller || controller.signal.aborted) return
    if (selectedImage && (!['image/png', 'image/jpeg'].includes(selectedImage.type) || selectedImage.size > 50_000_000)) {
      setFormError('pos.categoryImageInvalid')
      return
    }
    if (removeAndSave) { setCategoryImage(null); setRemovePhoto(true); setFormError('') }
    if (pendingImageCategoryId) {
      if (!selectedImage && !removingImage) return
      saveInProgress.current = true
      setSaving(true)
      try {
        if (await uploadImage(pendingImageCategoryId, selectedImage, controller.signal)) {
          setDialogOpen(false)
          dialogTrigger.current?.focus()
        }
      } finally {
        saveInProgress.current = false
        if (!controller.signal.aborted) setSaving(false)
      }
      return
    }
    codeGeneration.clearError()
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
    if (name.trim().length > 150) {
      setFormError('pos.categoryNameMustBeMaxCharactersOrFewer')
      return
    }
    if (parentId && !categories.some(category => category.id === parentId)) {
      setFormError('pos.selectAParentCategoryFromThisCompany')
      return
    }
    if (!isActiveCategoryParent(categories, parentId || null)) {
      setFormError('')
      event.currentTarget.querySelector<HTMLButtonElement>('#pos-category-parent')?.focus()
      return
    }
    if (parentId && unavailableParentIds.has(parentId)) {
      setFormError('pos.aCategoryCannotBePlacedInsideItselfOrOneOfItsDescendants')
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
        ? await updateCategory(catalog, editingId, { ...body, status: categoryStatus }, controller.signal)
        : await createCategory(catalog, body, controller.signal)
      if (controller.signal.aborted) return
      if (result.catalogId !== catalog.catalogId) throw new Error('pos.theSavedCategoryDidNotMatchTheSelectedCompany')
      if (editingId && String(result.id) !== editingId) throw new Error('pos.theSavedCategoryDidNotMatchTheSelectedCategory')
      const saved = toCategory(result)
      setCategories(current => [...current.filter(category => category.id !== saved.id), saved])
      setExpandedIds(new Set([...categories.map(category => category.id), saved.id]))
      setQuery('')
      setStatus('all')
      categoryPages.pagination.onPageChange(1)
      if ((selectedImage || removingImage) && !await uploadImage(saved.id, selectedImage, controller.signal)) return
      setDialogOpen(false)
      dialogTrigger.current?.focus()
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.status === 409) {
        try {
          const latest = await fetchCategories(catalog, controller.signal)
          if (controller.signal.aborted) return
          if (latest.some(category => category.catalogId === catalog.catalogId && String(category.id) !== editingId && category.code.trim().toLowerCase() === normalizedCode)) {
            setConflictingCode(normalizedCode)
            setFormError('')
          } else setFormError('pos.theCategoryChangedOrConflictsWithExistingDataCheckItsCodeAndParentThenTryAgain')
        } catch {
          if (!controller.signal.aborted) setFormError('pos.couldNotCheckTheConflictingCategoryCloseAndRefreshTheList')
        }
      } else if (error instanceof ApiError && error.status === 400) {
        setFormError('pos.checkTheCategoryFieldsAndParentThenTryAgain')
      } else if (error instanceof ApiError && error.status === 404) {
        setFormError('pos.theCategoryOrCompanyIsNoLongerAvailableCloseThisFormAndRefreshTheList')
      } else {
        setFormError('pos.couldNotConfirmTheSaveCloseThisFormAndRefreshTheListBeforeRetrying')
      }
    } finally {
      saveInProgress.current = false
      if (!controller.signal.aborted) setSaving(false)
    }
  }

  if (loading) return <main className="pos-categories"><PosDirectoryState message={t('pos.loadingCategories')} /></main>
  if (loadError) return <main className="pos-categories"><PosDirectoryState message={t(loadError)} error onRetry={() => setReload(value => value + 1)} /></main>

  return <main className="pos-categories">
    <TablePanel className="pos-categories__panel pos-categories__category-panel" inert={Boolean(viewingCategory)}>
      <TableToolbar
        search={<SearchField value={query} onChange={event => setQuery(event.target.value)} placeholder={t('pos.searchCategories')} aria-label={t('pos.searchCategories')} />}

        actions={<>{ordering ? <span className="pos-categories__saving-indicator" aria-hidden="true" /> : null}<Button ref={addButton} disabled={mutationBusy} onClick={openCreate}><IconPlus /> {t('pos.addCategory')}</Button></>}
      />
      {draggedId ? <p className="sr-only" role="status">{dropLabel}</p> : null}
      {orderMessage ? <p className="sr-only" role="status">{t(orderMessage)}</p> : null}
      {orderError || statusError || (formNeedsReload && !dialogOpen) ? <div className="pos-categories__drag-error pos-list-recovery" role="alert"><span>{t(orderError || statusError || formError)}</span><Button variant="secondary" disabled={mutationBusy || dialogOpen || Boolean(deleteTarget)} onClick={reloadList}>{t('pos.reloadList')}</Button></div> : null}
      <div ref={categoryPages.tableRef} className="pos-categories__table-wrap">
        <table className="pos-categories__table">
          <thead><tr><th scope="col">{t('pos.category')}</th><th scope="col">{t('pos.categoryCode')}</th><th scope="col">{t('pos.categoryDescription')}</th><th scope="col">{t('pos.itemPrefix')}</th><th scope="col">{t('pos.products')}</th><th scope="col"><span className="ui-column-heading">{t('pos.status')}<ColumnFilter id="pos-category-status" label={t('pos.filterCategoriesByStatus')} value={status} onChange={value => setStatus(value as typeof status)} options={[{ value: 'all', label: t('pos.allStatuses') }, { value: 'active', label: t('pos.active') }, { value: 'inactive', label: t('pos.inactive') }]} /></span></th><th scope="col"><span className="sr-only">{t('pos.actions')}</span></th></tr></thead>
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
                aria-label={t('pos.reorderName', { name: category.name })} title={t('pos.reorder')}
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
              {hasChildren ? <button type="button" className={`pos-categories__tree-toggle${expandedIds.has(category.id) || query || status !== 'all' ? ' is-expanded' : ''}`} aria-expanded={Boolean(expandedIds.has(category.id) || query || status !== 'all')} aria-label={t(expandedIds.has(category.id) ? 'pos.collapseName' : 'pos.expandName', { name: category.name })} onClick={() => setExpandedIds(current => { const next = new Set(current); if (next.has(category.id)) next.delete(category.id); else next.add(category.id); return next })}>›</button> : <span className="pos-categories__tree-spacer" />}
              {/* <span className="pos-categories__category-icon" aria-hidden="true">🏷️</span> */}
              <span><strong>{category.name}</strong><small><em className="pos-categories__level">{depth === 0 ? t('pos.parent') : depth === 1 ? t('pos.child') : t('pos.levelLevel', { level: depth + 1 })}</em></small></span>
            </div></td>
            <td><span className="pos-categories__code">{category.code}</span></td>
            <td className="pos-categories__description">{category.description || '—'}</td>
            <td>{category.itemPrefix ? <span className="pos-categories__code">{category.itemPrefix}</span> : '—'}</td>
            <td><span title={t('pos.itemCountsAreNotAvailableYet')}>—</span></td>
            <td><StatusButton active={category.status === 'active'} role="switch" aria-label={t('pos.nameActive', { name: category.name })} aria-checked={category.status === 'active'} aria-busy={statusUpdatingId === category.id}
              disabled={mutationBusy || dialogOpen || Boolean(deleteTarget) || Boolean(statusError) || (hasChildren && category.status === 'active')}
              title={hasChildren && category.status === 'active' ? t('pos.moveOrDeleteSubcategoriesBeforeMakingThisCategoryInactive') : undefined}
              onClick={() => void toggleCategoryStatus(category)}>
              {statusUpdatingId === category.id ? <span className="pos-categories__status-progress" aria-hidden="true" /> : null}
              {category.status === 'active' ? t('pos.active') : t('pos.inactive')}
            </StatusButton></td>
            <td><div className="pos-categories__actions">
              <button type="button" disabled={mutationBusy || dialogOpen || Boolean(deleteTarget)} aria-label={t('pos.viewName', { name: category.name })} title={t('pos.viewCategory')} onClick={event => openView(category, event.currentTarget)}><IconEye /></button>
              {category.status === 'active' ? <button type="button" disabled={mutationBusy} aria-label={t('pos.editName', { name: category.name })} onClick={event => openEdit(category, event.currentTarget)}><IconPencil /></button> : null}
              {category.status === 'inactive' ? <button type="button" className="pos-categories__action--danger" disabled={mutationBusy || Boolean(statusError)} aria-label={t('pos.deleteName', { name: category.name })} onClick={() => openDelete(category)}><IconTrash /></button> : null}
            </div></td>
          </tr>)}</tbody>
        </table>
        {draggedId ? <div className="pos-categories__end-drop" aria-label={t('pos.endOfCategoryList')} onDragOver={event => previewDrop(event, null)} onDrop={event => void applyDrop(event, null)} /> : null}
        {visibleRows.length === 0 ? <div className="pos-categories__empty"><strong>{categories.length ? t('pos.noCategoriesFound') : t('pos.noCategoriesYet')}</strong><p>{categories.length ? t('pos.tryAnotherSearchOrChangeTheStatusFilter') : t('pos.addTheFirstCategoryForThisCompany')}</p></div> : null}
      </div>
      <div className="pos-pagination" inert={mutationBusy || Boolean(draggedId) || dialogOpen || Boolean(deleteTarget)}><TablePagination id="pos-category-page-size" {...categoryPages.pagination} pagesLabel={t('pos.categoryPages')} menuPortal /></div>
    </TablePanel>

    {viewingCategory ? <PosDetailsDialog
      className="pos-category-detail"
      title={t('pos.viewCategory')}
      onClose={() => setViewingCategory(null)}
      returnFocusTo={dialogTrigger.current}
      intro={<div className="pos-category-detail__summary">
        <SavedCategoryImage key={viewingCategory.id} src={categoryImagePath(catalog, viewingCategory.id)} alt={viewingCategory.name} />
        <div>
          <h3>{viewingCategory.name}</h3>
          <span className="pos-category-detail__status" data-status={viewingCategory.status}>
            {t(viewingCategory.status === 'active' ? 'pos.active' : 'pos.inactive')}
          </span>
        </div>
      </div>}
      fields={[
        { label: t('pos.categoryCode'), value: viewingCategory.code },
        { label: t('pos.itemPrefix'), value: viewingCategory.itemPrefix },
        { label: t('pos.parentCategory'), value: viewingCategory.parentId === null ? t('pos.noneTopLevelCategory') : categories.find(category => category.id === viewingCategory.parentId)?.name ?? t('pos.unavailableCategory') },
        { label: t('pos.description'), value: viewingCategory.description, wide: true },
      ]}
    /> : null}

    <ConfirmDialog
      className="pos-categories__delete-dialog"
      open={deleteTarget !== null}
      variant="deletion"
      title={t('pos.deleteCategoryTitle')}
      description={<><p>{t('pos.permanentlyDeleteNameCodeFromThisCompanyThisCannotBeUndone', { name: deleteTarget?.name, code: deleteTarget?.code })}</p>{deleteNeedsReload ? <Button variant="secondary" disabled={deleting} onClick={reloadList}>{t('pos.reloadList')}</Button> : null}</>}
      warning={deleteHasChildren ? t('pos.thisCategoryHasSubcategoriesIncludingAnyInactiveOnesMoveOrDeleteThemFirst') : undefined}
      error={t(deleteError)}
      confirmLabel={t('pos.deleteCategory')}
      cancelLabel={t('pos.cancel')}
      busyLabel={t('pos.deleting')}
      busy={deleting}
      confirmDisabled={deleteHasChildren || !deleteIsInactive || Boolean(statusError)}
      onConfirm={confirmDelete}
      onCancel={closeDelete}
    />

    {dialogOpen ? <div className="pos-categories__scrim" onMouseDown={event => { if (event.target === event.currentTarget) closeDialog() }}>
      <section className="pos-categories__dialog app-modal-template" role="dialog" aria-modal="true" aria-labelledby="category-dialog-title" aria-busy={saving}>
        <header><div><span className="pos-categories__dialog-icon">▦</span><div><h2 id="category-dialog-title">{editingId ? t('pos.editCategory') : t('pos.newCategory')}</h2><p>{editingId ? t('pos.updateThisCategoryInTheSelectedCompany') : t('pos.addACategoryToTheSelectedCompany')}</p></div></div><button type="button" disabled={saving} aria-label={t('pos.closeDialog')} onClick={closeDialog}><IconX /></button></header>
        <form id="pos-category-form" noValidate onSubmit={saveCategory}>
          {formError && !pendingImageCategoryId ? <div className="pos-categories__error pos-list-recovery" role="alert"><span>{t(formError, { max: 150 })}</span>{formNeedsReload ? <Button variant="secondary" disabled={saving} onClick={reloadList}>{t('pos.reloadList')}</Button> : null}</div> : null}
          <fieldset className="pos-categories__metadata" disabled={Boolean(pendingImageCategoryId)}>
          <label className="pos-categories__field"><span>{t('pos.categoryName')} <b>*</b></span><TextField id="pos-category-name" autoFocus required maxLength={150} disabled={saving} value={name} hasError={Boolean(nameError)} aria-invalid={Boolean(nameError)} aria-describedby={nameError ? 'pos-category-name-error' : undefined} onChange={event => setName(event.target.value)} placeholder={t('pos.eGSeasonalDrinks')} />{nameError ? <small id="pos-category-name-error" className="pos-categories__field-error" role="alert">{t(nameError)}</small> : null}</label>
          <div className="pos-categories__field"><label htmlFor="pos-category-code">{t('pos.categoryCode')} <b>*</b></label><div className="pos-code-field"><TextField id="pos-category-code" required maxLength={50} disabled={saving || codeGeneration.generating} value={code} hasError={Boolean(codeError)} aria-invalid={Boolean(codeError)} aria-describedby={codeError ? 'pos-category-code-error' : undefined} onChange={event => { setCode(event.target.value); setConflictingCode(''); codeGeneration.clearError() }} placeholder={t('pos.numericCodeExample')} />{!editingId ? <Button variant="secondary" disabled={saving || codeGeneration.generating} aria-label={t('pos.generateCategoryCode')} onClick={() => void codeGeneration.generate(signal => generateCategoryCode(catalog, signal), generated => { setCode(generated); setConflictingCode('') })}>{t(codeGeneration.generating ? 'pos.generatingCode' : 'pos.generateCode')}</Button> : null}</div>{codeError ? <small id="pos-category-code-error" className="pos-categories__field-error" role="alert">{t(codeError)}</small> : null}</div>
          <label className="pos-categories__field"><span>{t('pos.itemPrefix')} <small>{t('pos.optional')}</small></span><TextField maxLength={12} disabled={saving} value={itemPrefix} onChange={event => setItemPrefix(event.target.value)} placeholder={t('pos.eGBEV')} /></label>
          <div className="pos-categories__field"><label htmlFor="pos-category-parent">{t('pos.parentCategory')} <small>{t('pos.optional')}</small></label><SelectField id="pos-category-parent" label={t('pos.parentCategory')} disabled={saving} value={parentId} onChange={setParentId} aria-invalid={Boolean(parentError)} aria-describedby={parentError ? 'pos-category-parent-error' : undefined} options={[{ value: '', label: t('pos.noneTopLevelCategory') }, ...parentOptions.map(({ category, depth }) => ({ value: category.id, label: `${'— '.repeat(depth)}${category.name}`, disabled: !isActiveCategoryParent(categories, category.id) }))]} />{parentError ? <small id="pos-category-parent-error" className="pos-categories__field-error" role="alert">{t(parentError)}</small> : null}</div>
          <label className="pos-categories__field pos-categories__field--description"><span>{t('pos.description')} <small>{t('pos.optional')}</small></span><textarea rows={3} maxLength={255} disabled={saving} value={description} onChange={event => setDescription(event.target.value)} placeholder={t('pos.categoryDescriptionPlaceholder')} /></label>
          {editingId ? <div className="pos-categories__field"><label htmlFor="pos-category-form-status">{t('pos.status')}</label><SelectField id="pos-category-form-status" label={t('pos.status')} title={editingHasChildren ? t('pos.moveOrDeleteSubcategoriesBeforeMakingThisCategoryInactive') : undefined} aria-invalid={Boolean(categoryStatusError)} aria-describedby={categoryStatusError ? 'pos-category-status-error' : undefined} disabled={saving} value={categoryStatus} onChange={value => setCategoryStatus(value as CategoryResponse['status'])} options={[{ value: 'ACTIVE', label: t('pos.active') }, { value: 'INACTIVE', label: t('pos.inactive'), disabled: editingHasChildren }]} />{categoryStatusError ? <small id="pos-category-status-error" className="pos-categories__field-error" role="alert">{t(categoryStatusError)}</small> : null}</div> : null}
          </fieldset>
          <aside className="pos-photo-upload" aria-labelledby="pos-category-image-title">
            <h3 id="pos-category-image-title"><label htmlFor="pos-category-image">{t('pos.categoryImage')}</label></h3>
            {categoryImagePreview
              ? <SavedCategoryImage key={categoryImagePreview} src={categoryImagePreview} alt={name} />
              : editingId && !removePhoto
              ? <SavedCategoryImage key={editingId} src={categoryImagePath(catalog, editingId)} alt={name} />
              : <div className="pos-category-detail__picture" aria-hidden="true"><IconFolder /></div>}
            <small id="pos-category-image-formats">JPEG / PNG · 1 photo · 50 MB</small>
            <input id="pos-category-image" type="file" accept="image/jpeg,image/png" disabled={saving} aria-describedby="pos-category-image-formats" onChange={event => { const file = event.target.files?.[0]; if (file) { setCategoryImage(file); setRemovePhoto(false); setFormError('') } event.target.value = '' }} />
            {categoryImage && <small>{categoryImage.name}</small>}
            {pendingImageCategoryId && formError && <span className="pos-photo-upload__error" role="alert">{t(formError)}</span>}
            {editingId && (removePhoto
              ? <Button variant="secondary" disabled={saving} onClick={() => { if (pendingImageCategoryId) { closeDialog(); return } setRemovePhoto(false); setFormError('') }}>{t('pos.undoImageRemoval')}</Button>
              : <Button type="button" variant="secondary" disabled={saving} onClick={() => { setCategoryImage(null); setRemovePhoto(true); setFormError('') }}>{t('pos.removeImage')}</Button>)}
          </aside>
        </form>
        <footer className="pos-categories__dialog-actions">
          <Button variant="secondary" disabled={saving} onClick={closeDialog}>{t(pendingImageCategoryId ? 'pos.close' : 'pos.cancel')}</Button>
          <Button type="submit" form="pos-category-form" disabled={saving || codeGeneration.generating || Boolean(pendingImageCategoryId && !categoryImage && !removePhoto)}>
            {saving ? t('pos.saving') : pendingImageCategoryId ? t('pos.retryCategoryImage') : t('pos.saveCategory')}
          </Button>
        </footer>
      </section>
    </div> : null}
  </main>
}
