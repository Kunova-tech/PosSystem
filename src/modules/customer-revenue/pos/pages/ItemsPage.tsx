import { MenuBooks } from '../components/MenuBooks'
import { StatusButton } from '@/components/ui/StatusButton'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { IconButton } from '@/components/ui/IconButton'
import { SelectField } from '@/components/ui/SelectField'
import { TablePanel } from '@/components/ui/TablePanel'
import { TablePagination } from '@/components/ui/TablePagination'
import { useTablePagination } from '@/components/ui/useTablePagination'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { ColumnFilter } from '@/components/ui/ColumnFilter'
import { TextField } from '@/components/ui/TextField'
import { SearchField } from '@/components/ui/SearchField'
import { IconCopy, IconPlus, IconPencil, IconTrash, IconX, IconEye, IconSliders } from '@/components/icons/Icons'
import { CentralCatalogGate } from '../components/CentralCatalogGate'
import { ItemCompanyDialog } from '../components/ItemCompanyDialog'
import { PosDetailsDialog } from '../components/PosDetailsDialog'
import { AssignmentDetails, ItemClassAssignments, productLabels } from '../components/ItemClassAssignments'
import { fetchItemClasses, type ItemClass } from '../services/itemClassService'
import { usePosCatalog } from '../hooks/usePosCatalog'
import { posOwnerKey, type PosCatalogContext } from '../services/posCatalogService'
import { useCompanyStore } from '@/stores/companyStore'
import { ApiError } from '@/services/httpClient'
import { useCodeGeneration } from '../hooks/useCodeGeneration'
import { generateItemCode, itemCodeExample } from '../services/codeGenerationService'
import { fetchCategoriesWithItemReferences, type CategoryResponse } from '../services/categoryService'
import { catalogImageMaxBytes } from '../services/catalogImageLimits'
import { isOpenItemPricingConflict, itemImagePath, saveItemImage, removeItemImage, createItem, deleteItem, fetchItem, fetchItems, updateItem, updateItemDetails, updateCompanyItemStatus, type ItemResponse } from '../services/itemService'
import { buildItemRequest, ItemFormError, itemToDraft, itemUpdateBody, newItemDraft, normalizeItemQuantity, type ItemDraft, type PriceDraft } from '../services/itemForm'
import './ItemsPage.css'
import './PosDirectory.css'

function ItemPhoto({ src, large = false }: { src?: string; large?: boolean }) {
  const [failed, setFailed] = useState<string>()
  return <span className={large ? 'pos-photo-upload__preview' : 'pos-items__photo'} aria-hidden="true">
    {src && failed !== src ? <img loading="lazy" src={src} alt="" onError={() => setFailed(src)} /> : '🍴'}
  </span>
}

export function ItemsPage() {
  const { t } = useTranslation()
  const { catalog, loading, error, retry } = usePosCatalog()
  if (loading) {
    return <main className="pos-items"><div className="pos-items__empty" role="status">{t('pos.loadingPosCatalog')}</div></main>
  }
  if (error) {
    return <main className="pos-items"><div className="pos-items__empty"><p role="alert">{t('pos.couldNotLoadPosCatalog')}</p><Button onClick={retry}>{t('pos.retry')}</Button></div></main>
  }
  if (!catalog) return <CentralCatalogGate>{central => <CatalogItemsPage catalog={central} />}</CentralCatalogGate>

  // Reset forms, prices and pending requests when the selected catalog changes.
  return <CatalogItemsPage key={`${posOwnerKey(catalog)}:${catalog.catalogId}`} catalog={catalog} />
}

function CatalogItemsPage({ catalog }: { catalog: PosCatalogContext }) {
  const { t } = useTranslation()
  const codeGeneration = useCodeGeneration()
  const central = catalog.type === 'central'
  const openLibrary = useCompanyStore(state => state.setSelectedGroup)
  const developerMode = import.meta.env.VITE_ENABLE_ITEM_CLONING === 'true'
  const [items, setItems] = useState<ItemResponse[]>([])
  const [menuItems, setMenuItems] = useState<Set<number> | null>(null)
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
  const [viewingItem, setViewingItem] = useState<ItemResponse | null>(null)
  const [companyItem, setCompanyItem] = useState<ItemResponse | null>(null)
  const [editingItem, setEditingItem] = useState<ItemResponse | null>(null)
  const [draft, setDraft] = useState<ItemDraft>(() => newItemDraft(t('pos.regularPriceName')))
  const [classLookup, setClassLookup] = useState<Map<number, ItemClass> | null>(null)
  const [classFailed, setClassFailed] = useState(false)
  const [classRetry, setClassRetry] = useState(0)
  const [openingMode, setOpeningMode] = useState<'view' | 'edit' | 'clone' | null>(null)
  const classItem = editingItem ?? viewingItem
  const classCatalog = useMemo(() => central && classItem
    ? { ...catalog, classItemId: classItem.id, classCatalogId: classItem.assignmentCatalogId ?? catalog.catalogId }
    : catalog, [catalog, central, classItem])
  const needsClasses = openingMode === 'edit' || openingMode === 'clone' || dialogOpen || !!viewingItem?.classAssignments.length
  useEffect(() => {
    setClassLookup(null)
    setClassFailed(false)
    if (!needsClasses) return
    const controller = new AbortController()
    fetchItemClasses(classCatalog, controller.signal)
      .then(rows => { if (!controller.signal.aborted) setClassLookup(new Map(rows.map(row => [row.id, row]))) })
      .catch(() => { if (!controller.signal.aborted) setClassFailed(true) })
    return () => controller.abort()
  }, [classCatalog, needsClasses, classRetry])
  const lookup = {
    classes: classLookup ?? new Map<number, ItemClass>(), loading: !classLookup && !classFailed,
    failed: classFailed, retry: () => setClassRetry(value => value + 1),
  }
  const editingSharedItem = !!editingItem?.ownerCatalogId && editingItem.ownerCatalogId !== catalog.catalogId
  const editingCompanyDetails = catalog.type === 'company' && !!editingItem
  const waitingForClasses = !editingSharedItem && !classLookup && (!!draft.classAssignments.length || !!editingItem?.classAssignments.length)
  const [formError, setFormError] = useState('')
  useEffect(() => {
    if (formError) dialogRef.current?.querySelector('.pos-items__error')?.scrollIntoView({ block: 'nearest' })
  }, [formError])
  const [formErrorValues, setFormErrorValues] = useState<Record<string, string | number>>({})
  const [validationAttempted, setValidationAttempted] = useState(false)
  const [conflictingCode, setConflictingCode] = useState('')
  const [conflictingName, setConflictingName] = useState('')
  const [removePhoto, setRemovePhoto] = useState(false)
  const [photo, setPhoto] = useState<File | null>(null)
  const [preview, setPreview] = useState<string>()
  const [photoUploadFailed, setPhotoUploadFailed] = useState(false)
  const [photoVersions, setPhotoVersions] = useState<Record<number, number>>({})
  const invalidPhoto = photo && (!['image/jpeg', 'image/png'].includes(photo.type) || !photo.size || photo.size > catalogImageMaxBytes)
  useEffect(() => {
    if (!dialogOpen) {
      setPhoto(null)
      setRemovePhoto(false)
      setPhotoUploadFailed(false)
    }
    const url = photo && !invalidPhoto ? URL.createObjectURL(photo) : undefined
    setPreview(url)
    return () => { if (url) URL.revokeObjectURL(url) }
  }, [dialogOpen, photo, invalidPhoto])

  function photoUrl(item: ItemResponse) {
    if (!item.hasImage) return undefined
    const { id } = item
    const version = photoVersions[id]
    return itemImagePath(catalog, id) + (version ? '?v=' + version : '')
  }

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
  const generatedCode = useRef<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    requests.current = controller
    setLoading(true)
    setLoadError('')
    setCategoryError('')
    void Promise.allSettled([fetchItems(catalog, controller.signal), fetchCategoriesWithItemReferences(catalog, controller.signal)]).then(([itemResult, categoryResult]) => {
      if (controller.signal.aborted) return
      if (itemResult.status === 'fulfilled') {
        setItems(itemResult.value)
        setActionError('')
        setRequiresRefresh(false)
      } else setLoadError('pos.couldNotLoadItemsCheckTheBackendConnectionAndTryAgain')
      if (categoryResult.status === 'fulfilled') {
        setCategories(categoryResult.value)
      } else {
        setCategories([])
        setCategoryError('pos.couldNotLoadCategoriesRefreshBeforeCreatingOrEditingItems')
      }
      setLoading(false)
    })
    return () => controller.abort()
  }, [catalog, reload])

  useEffect(() => {
    if (!dialogOpen) return
    const previous = dialogTrigger.current
    dialogRef.current?.querySelector<HTMLElement>('[role="combobox"]:not(:disabled), input:not(:disabled)')?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      // A confirmation rendered in a portal owns Escape and Tab until it closes.
      if (event.target instanceof Element && event.target.closest('.ui-confirm-dialog')) return
      if (event.key === 'Escape' && !writeBusy.current) closeDialog()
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
  const codeExample = itemCodeExample(categoryById.get(Number(draft.categoryId))?.itemPrefix)
  const categoryOptions = useMemo(() => [{ value: '', label: t('pos.none') }, ...categories.filter(row => central || row.catalogId === catalog.catalogId).sort((a, b) => a.displayOrder - b.displayOrder || a.id - b.id).map(category => {
    const path = [category.name], visited = new Set([category.id])
    let parent = category.parentId === null ? undefined : categoryById.get(category.parentId)
    while (parent && !visited.has(parent.id)) {
      visited.add(parent.id)
      path.unshift(parent.name)
      parent = parent.parentId === null ? undefined : categoryById.get(parent.parentId)
    }
    return { value: String(category.id), label: `${path.join(' / ')} · ${category.code}${category.status === 'INACTIVE' ? ' (' + t('pos.inactive') + ')' : ''}`, disabled: category.status !== 'ACTIVE' }
  })], [categories, categoryById, catalog.catalogId, central, t])
  const filteredItems = useMemo(() => [...items].sort((a, b) => a.code.localeCompare(b.code) || a.id - b.id).filter(item => {
    if (central && menuItems && !menuItems.has(item.id)) return false
    const text = `${item.code} ${item.name} ${item.description} ${item.barcode ?? ''} ${categoryById.get(item.categoryId ?? -1)?.name ?? ''}`.toLowerCase()
    return text.includes(query.trim().toLowerCase()) && (statusFilter === 'all' || item.status === statusFilter)
  }), [items, query, statusFilter, categoryById, central, menuItems])
  const itemPages = useTablePagination(filteredItems, loading, `${query}\u0000${statusFilter}`)
  const busy = saving || deleting || openingId !== null || statusUpdatingId !== null || codeGeneration.generating || Boolean(viewingItem)
  const cannotEdit = busy || requiresRefresh || Boolean(categoryError) || Boolean(deleteTarget)
  function getFieldErrors() {
    const errors: Record<string, string> = {}
    for (const [field, label] of [['code', t('pos.itemCode')], ['name', t('pos.itemName')], ['description', t('pos.description')], ['uomCode', t('pos.uomCode')]] as const) {
      if (!draft[field].trim()) errors[field] = t('pos.fieldIsRequired', { field: label })
    }
    const normalizedCode = draft.code.trim().toLowerCase()
    if (normalizedCode && normalizedCode !== editingItem?.code.trim().toLowerCase() && (conflictingCode === normalizedCode || items.some(item => item.id !== editingItem?.id && item.code.trim().toLowerCase() === normalizedCode))) errors.code = t('pos.itemCodeIsAlreadyInUse')
    const normalizedName = draft.name.trim().toLowerCase()
    if (normalizedName && normalizedName !== editingItem?.name.trim().toLowerCase() && (conflictingName === normalizedName || items.some(item => item.id !== editingItem?.id && item.name.trim().toLowerCase() === normalizedName))) errors.name = t('pos.itemNameIsAlreadyInUse')
    if (normalizeItemQuantity(draft.itemQuantity) === null) errors.itemQuantity = t('pos.itemQuantityInvalid')
    if (draft.categoryId) {
      const category = categoryById.get(Number(draft.categoryId))
      if (!category) errors.categoryId = t('pos.selectACategoryFromThisCompany')
      else if (category.status !== 'ACTIVE' && category.id !== editingItem?.categoryId) errors.categoryId = t('pos.selectAnActiveItemCategory')
    }
    const priceNames = draft.prices.map(price => price.priceName.trim().toLowerCase())
    for (const price of draft.prices) {
      if (!price.priceName.trim()) errors[`name-${price.key}`] = t('pos.priceNameIsRequired')
      else if (priceNames.filter(name => name === price.priceName.trim().toLowerCase()).length > 1) errors[`name-${price.key}`] = t('pos.priceNameIsAlreadyUsedInThisItem')
      if (draft.productMode !== 'CHOOSER' && !price.amount.trim()) errors[`amount-${price.key}`] = t('pos.sellingPriceIsRequired')
    }
    return errors
  }
  const fieldErrors = validationAttempted ? getFieldErrors() : {}
  if (codeGeneration.error) fieldErrors.code = t(codeGeneration.error)

  function fieldProps(field: string, id: string) {
    return { id, hasError: Boolean(fieldErrors[field]), 'aria-invalid': Boolean(fieldErrors[field]), 'aria-describedby': fieldErrors[field] ? `${id}-error` : undefined }
  }
  function fieldMessage(field: string, id: string) {
    return fieldErrors[field] ? <small id={`${id}-error`} className="pos-items__field-error" role="alert">{fieldErrors[field]}</small> : null
  }

  function clearFieldError() { if (!requiresRefresh) setFormError('') }

  const formNeedsReload = requiresRefresh || formError === 'pos.couldNotCheckTheConflictingItemCloseAndRefreshTheList'

  function reloadList() {
    if (writeBusy.current || loading) return
    generatedCode.current = null
    codeGeneration.cancel()
    setDialogOpen(false)
    setDeleteTarget(null)
    setFormError('')
    setDeleteError('')
    setLoading(true)
    setReload(value => value + 1)
  }
  function patchDraft(patch: Partial<ItemDraft>) {
    clearFieldError()
    if ('code' in patch) {
      generatedCode.current = null
      codeGeneration.cancel()
      setConflictingCode('')
    }
    if ('name' in patch) setConflictingName('')
    setDraft(current => {
      if (patch.productMode === 'CHOOSER' || patch.openItem === false) {
        return { ...current, ...patch, openItem: false, allowNameOverride: false }
      }
      if (patch.openItem === true) {
        const prices = current.prices.map(price => price.isDefault && !price.amount.trim() ? { ...price, amount: '0.00' } : price)
        return { ...current, ...patch, prices }
      }
      return { ...current, ...patch }
    })
  }

  function generateCodeForCategory(categoryId: string) {
    if (editingItem || saving || requiresRefresh || writeBusy.current) return
    void codeGeneration.generate(signal => generateItemCode(catalog, categoryId, signal), code => {
      generatedCode.current = code
      setDraft(current => ({ ...current, code }))
      setConflictingCode('')
    })
  }

  function changeCategory(categoryId: string) {
    if (categoryId === draft.categoryId) return
    const regenerate = !editingItem && (codeGeneration.generating
      || (generatedCode.current !== null && draft.code === generatedCode.current))
    codeGeneration.cancel()
    clearFieldError()
    if (regenerate) {
      // A blank, automatically owned value also follows rapid category changes.
      generatedCode.current = ''
      setConflictingCode('')
    }
    setDraft(current => ({ ...current, categoryId, ...(regenerate ? { code: '' } : {}) }))
    if (regenerate) generateCodeForCategory(categoryId)
  }
  function patchPrice(key: string, patch: Partial<PriceDraft>) { clearFieldError(); setDraft(current => ({ ...current, prices: current.prices.map(price => price.key === key ? { ...price, ...patch } : price) })) }
  function closeDialog() { if (!writeBusy.current) { generatedCode.current = null; codeGeneration.cancel(); setDialogOpen(false) } }
  function openCreate() {
    if (writeBusy.current || cannotEdit) return
    dialogTrigger.current = addButton.current
    generatedCode.current = null
    codeGeneration.cancel()
    setDraft(newItemDraft(t('pos.regularPriceName')))
    setEditingItem(null)
    setFormError('')
    setValidationAttempted(false)
    setConflictingCode('')
    setConflictingName('')
    setDialogOpen(true)
  }

  async function openItemDetails(itemId: number, trigger: HTMLButtonElement, mode: 'view' | 'edit' | 'clone') {
    const controller = requests.current
    if (writeBusy.current || busy || dialogOpen || deleteTarget || (mode !== 'view' && cannotEdit) || (mode === 'clone' && !developerMode) || !controller || controller.signal.aborted) return
    dialogTrigger.current = trigger
    generatedCode.current = null
    codeGeneration.cancel()
    writeBusy.current = true
    setOpeningId(itemId)
    setOpeningMode(mode)
    setActionError('')
    try {
      // Both view and edit need the complete, current item and price list.
      const item = await fetchItem(catalog, String(itemId), controller.signal)
      if (controller.signal.aborted) return
      setItems(current => current.map(row => row.id === item.id ? item : row))
      if (mode === 'view') {
        setViewingItem(item)
        return
      }
      const copiedDraft = itemToDraft(item)
      if (mode === 'clone') {
        if (item.hasImage) {
          const response = await fetch(itemImagePath(catalog, item.id), { credentials: 'include', signal: controller.signal, cache: 'no-store' })
          if (response.ok && response.status !== 204) {
            const blob = await response.blob()
            if (controller.signal.aborted) return
            setPhoto(new File([blob], 'item-photo', { type: blob.type }))
          } else if (!response.ok && response.status !== 404) {
            throw new Error('Could not copy item photo.')
          }
          if (controller.signal.aborted) return
        }
        setEditingItem(null)
        setDraft({
          ...copiedDraft, code: '', name: '', originalItemQuantity: null, status: 'ACTIVE',
          prices: copiedDraft.prices.map(price => ({ ...price, id: null })),
        })
      } else {
        setEditingItem(item)
        setDraft(copiedDraft)
      }
      setFormError('')
      setValidationAttempted(false)
      setConflictingCode('')
      setConflictingName('')
      setDialogOpen(true)
    } catch {
      if (!controller.signal.aborted) setActionError('pos.couldNotOpenThisItemRefreshTheListAndTryAgain')
    } finally {
      writeBusy.current = false
      if (!controller.signal.aborted) { setOpeningId(null); setOpeningMode(null) }
    }
  }

  async function savePhoto(item: ItemResponse, file: File | null, signal: AbortSignal) {
    const { id } = item
    try {
      if (file) await saveItemImage(catalog, id, file, signal)
      else await removeItemImage(catalog, id, signal)
      if (signal.aborted) return
      setItems(current => current.map(row => row.id === id ? { ...row, hasImage: !!file } : row))
      setPhotoVersions(current => ({ ...current, [id]: (current[id] ?? 0) + 1 }))
      setDialogOpen(false)
      setMessage('pos.itemSaved')
    } catch {
      if (!signal.aborted) {
        setEditingItem(item)
        setDraft(itemToDraft(item))
        setPhotoUploadFailed(true)
      }
    }
  }

  async function saveItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    const removeAndSave = submitter instanceof HTMLButtonElement && submitter.name === 'imageAction' && submitter.value === 'remove'
    const removingImage = removePhoto || removeAndSave
    const selectedPhoto = removingImage ? null : photo
    const controller = requests.current
    if (writeBusy.current || requiresRefresh || codeGeneration.generating || !controller || controller.signal.aborted) return
    if ((selectedPhoto && invalidPhoto) || waitingForClasses) return
    if (removeAndSave) { setPhoto(null); setRemovePhoto(true); setPhotoUploadFailed(false) }
    codeGeneration.clearError()
    setValidationAttempted(true)
    const errors = getFieldErrors()
    if (Object.keys(errors).length) {
      setFormError('')
      const invalidIds = new Set(Object.keys(errors).map(field => field === 'code' ? 'pos-item-code' : field === 'description' ? 'pos-item-description' : field === 'uomCode' ? 'pos-item-uom'
        : field === 'name' ? 'pos-item-name' : field === 'itemQuantity' ? 'pos-item-quantity' : field === 'categoryId' ? 'pos-item-category'
        : field.startsWith('name-') ? `pos-item-price-${field.slice(5)}` : `pos-item-amount-${field.slice(7)}`))
      Array.from(event.currentTarget.querySelectorAll<HTMLElement>('input[required], button[role="combobox"]')).find(input => invalidIds.has(input.id))?.focus()
      return
    }
    let body
    try {
      body = buildItemRequest(draft, editingSharedItem ? undefined : lookup.classes)
      if (body.categoryId !== null && !categoryById.has(body.categoryId)) throw new Error('pos.selectACategoryFromThisCompany')
      const existingIds = new Set(editingItem?.prices.map(price => price.id) ?? [])
      if (body.prices.some(price => price.id !== null && !existingIds.has(price.id))) throw new Error('pos.couldNotVerifyThisPriceListReopenTheItem')
    } catch (error) {
      setFormError(error instanceof Error && error.message.startsWith('pos.') ? error.message : 'pos.checkTheItemFields')
      setFormErrorValues(error instanceof ItemFormError ? error.values : {})
      return
    }
    writeBusy.current = true
    setSaving(true)
    setFormError('')
    try {
      const { status: _status, expectedItemQuantity: _expectedItemQuantity, ...createBody } = body
      const update = editingItem && itemUpdateBody(body, editingItem)
      const saved = editingItem && update
        ? await (catalog.type === 'company' ? updateItemDetails : updateItem)(catalog, String(editingItem.id), update, controller.signal)
        : await createItem(catalog, createBody, controller.signal)
      if (controller.signal.aborted) return
      setValidationAttempted(false)
      setConflictingCode('')
      setConflictingName('')
      setFormError('')
      setEditingItem(saved)
      setDraft(itemToDraft(saved))
      setItems(current => [...current.filter(item => item.id !== saved.id), saved])
      setQuery('')
      setStatusFilter('all')
      itemPages.pagination.onPageChange(1)
      if (selectedPhoto || removingImage) {
        await savePhoto(saved, selectedPhoto, controller.signal)
        return
      }
      setDialogOpen(false)
      setMessage('pos.itemSaved')
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.status === 409 && error.message === 'This item code is unavailable.') {
        setConflictingCode(draft.code.trim().toLowerCase())
        setFormError('')
      } else if (error instanceof ApiError && error.status === 409 && error.message === 'Item name is already in use.') {
        setConflictingName(draft.name.trim().toLowerCase())
        setFormError('')
      } else if (error instanceof ApiError && error.status === 409 && error.message === 'Item quantity changed. Reopen the item before saving.') {
        setRequiresRefresh(true)
        setFormError('pos.itemQuantityChanged')
      } else if (isOpenItemPricingConflict(error)) {
        setFormError('pos.openItemPricingConflict')
      } else if (error instanceof ApiError && error.status === 409) {
        try {
          const [latest, latestCategories] = await Promise.all([
            fetchItems(catalog, controller.signal), fetchCategoriesWithItemReferences(catalog, controller.signal),
          ])
          if (controller.signal.aborted) return
          setCategories(latestCategories)
          const selectedCategory = latestCategories.find(category => category.id === body.categoryId)
          if (latest.some(item => item.id !== editingItem?.id && item.code.trim().toLowerCase() === draft.code.trim().toLowerCase())) {
            setConflictingCode(draft.code.trim().toLowerCase())
            setFormError('')
          } else if (latest.some(item => item.id !== editingItem?.id && item.name.trim().toLowerCase() === draft.name.trim().toLowerCase())) {
            setConflictingName(draft.name.trim().toLowerCase())
            setFormError('')
          } else if (body.categoryId !== null && (!selectedCategory
            || (selectedCategory.status !== 'ACTIVE' && body.categoryId !== editingItem?.categoryId))) {
            setFormError('')
          } else if (body.classAssignments.length || (editingItem && (editingItem.productMode !== body.productMode || editingItem.status !== body.status))) {
            setFormError('pos.assignmentConflict')
          } else setFormError('pos.thisItemConflictsWithExistingDataItsCodeMayBeReservedByADeletedItemOrItsCategoryOrPricesChanged')
        } catch {
          if (!controller.signal.aborted) setFormError('pos.couldNotCheckTheConflictingItemCloseAndRefreshTheList')
        }
      } else if (error instanceof ApiError && error.status === 400) {
        setFormError(body.classAssignments.length ? 'pos.invalidAssignment' : 'pos.checkTheItemFieldsQuantityPriceNamesAndDefaultPrice')
      } else {
        setRequiresRefresh(true)
        setFormError('pos.couldNotConfirmTheSaveCloseAndRefreshTheListBeforeTryingAgain')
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
      const latest = await fetchItem(catalog, String(itemId), controller.signal)
      if (controller.signal.aborted) return
      const status = latest.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'
      attemptedSave = true
      const saved = catalog.type === 'company'
        ? await updateCompanyItemStatus(catalog, String(itemId), status, controller.signal)
        : await updateItem(catalog, String(itemId), { ...itemUpdateBody(buildItemRequest(itemToDraft(latest)), latest), status }, controller.signal)
      if (controller.signal.aborted) return
      setItems(current => current.map(item => item.id === saved.id ? saved : item))
      setMessage('pos.itemStatusUpdated')
    } catch (error) {
      if (controller.signal.aborted) return
      setActionError(error instanceof ApiError && error.status === 409
        ? 'pos.assignmentStatusConflict' : 'pos.couldNotConfirmTheStatusChangeRefreshTheListBeforeTryingAgain')
      if (attemptedSave) setRequiresRefresh(true)
    } finally {
      writeBusy.current = false
      if (!controller.signal.aborted) setStatusUpdatingId(null)
    }
  }

  function openDelete(item: ItemResponse, trigger: HTMLElement) {
    if (writeBusy.current || busy || dialogOpen || deleteTarget || requiresRefresh || item.status !== 'INACTIVE') return
    dialogTrigger.current = trigger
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
      await deleteItem(catalog, String(deleteTarget.id), controller.signal)
      if (controller.signal.aborted) return
      setItems(current => current.filter(item => item.id !== deleteTarget.id))
      setDeleteTarget(null)
      setMessage('pos.itemDeleted')
    } catch (error) {
      if (controller.signal.aborted) return
      setRequiresRefresh(true)
      setDeleteError(error instanceof ApiError && error.status === 409
        ? 'pos.assignmentDeleteConflict'
        : error instanceof ApiError && error.status === 404
          ? 'pos.theItemOrCompanyIsNoLongerAvailableCancelAndRefreshTheList'
          : 'pos.couldNotConfirmDeletionCancelAndRefreshBeforeTryingAgain')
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

  if (loading) return <main className="pos-items"><div className="pos-items__empty" role="status">{t('pos.loadingItems')}</div></main>
  if (loadError) return <main className="pos-items"><div className="pos-items__empty"><p role="alert">{t(loadError)}</p><Button onClick={() => setReload(value => value + 1)}>{t('pos.retry')}</Button></div></main>

  return <main className="pos-items">
    {/* {central && <h2 className="pos-items__library-heading">{t('pos.centralItemLibrary')}</h2>} */}
    <TablePanel className="pos-items__panel" inert={Boolean(viewingItem)}>
      <TableToolbar
        search={<SearchField value={query} onChange={event => setQuery(event.target.value)} placeholder={t('pos.searchCodeNameDescriptionOrBarcode')} aria-label={t('pos.searchItems')} />}

        actions={central
          ? <>
              <MenuBooks items={items} onFilter={setMenuItems} />
              <Button ref={addButton} disabled={cannotEdit} onClick={openCreate}><IconPlus /> {t('pos.addItem')}</Button>
            </>
          : <Button variant="secondary" onClick={() => openLibrary(null)}>{t('pos.centralItemLibrary')}</Button>}
      />
      {categoryError || actionError || (formNeedsReload && !dialogOpen && !deleteTarget) ? <div className="pos-items__page-error pos-list-recovery" role="alert"><span>{t(actionError || categoryError || formError || 'pos.reloadListBeforeContinuing')}</span><Button variant="secondary" disabled={busy || dialogOpen || Boolean(deleteTarget)} onClick={reloadList}>{t('pos.reloadList')}</Button></div> : null}
      <p className="sr-only" role="status">{t(message)}</p>
      <div ref={itemPages.tableRef} className="pos-items__table-wrap"><table className="pos-items__table">
        <thead><tr><th scope="col">{t('pos.item')}</th><th scope="col">{t('pos.codeBarcode')}</th><th scope="col">{t('pos.category')}</th><th scope="col">{t('pos.itemQuantity')}</th><th scope="col">{t('pos.uom')}</th><th scope="col">{t('pos.defaultPrice')}</th><th scope="col"><span className="ui-column-heading">{t('pos.status')}<ColumnFilter id="pos-item-status" label={t('pos.filterItemsByStatus')} value={statusFilter} onChange={setStatusFilter} options={[{ value: 'all', label: t('pos.allStatuses') }, { value: 'ACTIVE', label: t('pos.active') }, { value: 'INACTIVE', label: t('pos.inactive') }]} /></span></th><th scope="col"><span className="sr-only">{t('pos.actions')}</span></th></tr></thead>
        <tbody>{itemPages.rows.map(item => {
          const defaultPrice = item.prices.find(price => price.isDefault)!
          const category = item.categoryId === null ? undefined : categoryById.get(item.categoryId)
          return <tr key={item.id}>
            <td><div className="pos-items__item"><ItemPhoto src={photoUrl(item)} />
              <span><strong>{item.name}</strong><small>{item.description || item.shortDescription || item.longDescription || '—'}</small>
                {/* {item.ownerCatalogId && item.ownerCatalogId !== catalog.catalogId && 
                  <small>{t('pos.itemSourceCompany', { name: item.ownerName ?? t('pos.centralItemLibrary') })}</small>
                } */}
              </span></div></td>
            <td><span className="pos-items__identifier"><strong>{item.code}</strong><small>{item.barcode || '—'}</small></span></td>
            <td><span className="pos-items__category">{category ? category.name : item.categoryId === null ? '—' : t(categoryError ? 'pos.itemCategoryLoadFailed' : 'pos.unavailableCategory')}{category?.status === 'INACTIVE' ? <span className="pos-items__category-note"> · {t('pos.inactive')}</span> : null}</span></td>
            <td>{item.itemQuantity.toLocaleString(undefined, { maximumFractionDigits: 3 })}</td><td><span className="pos-items__code">{item.uomCode}</span></td>
            <td><span className="pos-items__price"><strong>{defaultPrice.sellingPrice.toFixed(2)}</strong><small>{defaultPrice.priceName}{item.prices.length > 1 ? ' · ' + t('pos.countPrices', { count: item.prices.length }) : ''}</small></span></td>
            <td><StatusButton active={item.status === 'ACTIVE'} role="switch" aria-label={t('pos.nameActive', { name: item.name })} aria-checked={item.status === 'ACTIVE'} aria-busy={statusUpdatingId === item.id} disabled={catalog.type === 'group' || busy || requiresRefresh || dialogOpen || Boolean(deleteTarget)} onClick={() => void toggleStatus(item.id)}>{statusUpdatingId === item.id ? <span className="pos-items__spinner" aria-hidden="true" /> : null}{item.status === 'ACTIVE' ? t('pos.active') : t('pos.inactive')}</StatusButton></td>
            <td><div className="pos-items__actions">{central && developerMode && (!item.ownerCatalogId || item.ownerCatalogId === catalog.catalogId || !item.classAssignments.length) && <button type="button" aria-label={t('pos.cloneItemName', { name: item.name })} title={t('pos.cloneItem')} disabled={cannotEdit} aria-busy={openingId === item.id && openingMode === 'clone'} onClick={event => void openItemDetails(item.id, event.currentTarget, 'clone')}>{openingId === item.id && openingMode === 'clone' ? <span className="pos-items__spinner" aria-hidden="true" /> : <IconCopy />}</button>}<button type="button" aria-label={t('pos.viewName', { name: item.name })} title={t('pos.viewItem')} aria-busy={openingId === item.id && openingMode === 'view'} disabled={busy || dialogOpen || Boolean(deleteTarget)} onClick={event => void openItemDetails(item.id, event.currentTarget, 'view')}>{openingId === item.id && openingMode === 'view' ? <span className="pos-items__spinner" aria-hidden="true" /> : <IconEye />}</button>{central && (!item.ownerCatalogId || item.ownerCatalogId === catalog.catalogId) && <button type="button" aria-label={t('pos.editItemDetails')} title={t('pos.editItemDetails')} aria-busy={openingId === item.id && openingMode === 'edit'} disabled={cannotEdit} onClick={event => void openItemDetails(item.id, event.currentTarget, 'edit')}>{openingId === item.id && openingMode === 'edit' ? <span className="pos-items__spinner" aria-hidden="true" /> : <IconPencil />}</button>}{(catalog.type === 'company' || central) && <button type="button"
                aria-label={t(central ? 'pos.manageItemListings' : 'pos.editItemCompaniesAndPrices')} title={t(central ? 'pos.manageItemListings' : 'pos.editItemCompaniesAndPrices')}
                disabled={cannotEdit || dialogOpen} onClick={() => setCompanyItem(item)}><IconSliders /></button>}{central && item.status === 'INACTIVE' && (!item.ownerCatalogId || item.ownerCatalogId === catalog.catalogId) &&
              <button type="button" className="pos-items__action--danger" aria-label={t('pos.deleteName', { name: item.name })} disabled={busy || requiresRefresh || dialogOpen || Boolean(deleteTarget)} onClick={event => openDelete(item, event.currentTarget)}><IconTrash /></button>}</div></td>
          </tr>
        })}</tbody>
      </table>{filteredItems.length === 0 ? <div className="pos-items__empty"><strong>{items.length ? t('pos.noItemsFound') : t('pos.noItemsYet')}</strong><p>{items.length ? t('pos.tryAnotherSearchOrStatus') : central ? '' : t('pos.noItemsListedForCompany')}</p></div> : null}</div>
      <div className="pos-pagination" inert={busy || dialogOpen || Boolean(deleteTarget)}><TablePagination id="pos-item-page-size" {...itemPages.pagination} pagesLabel={t('pos.itemPages')} menuPortal /></div>
    </TablePanel>

    {viewingItem ? <PosDetailsDialog className="pos-item-view" intro={
      <section className="pos-item-view__summary" aria-labelledby="pos-item-view-name">
        <ItemPhoto large src={photoUrl(viewingItem)} />
        <div>
          <span className="pos-item-view__code">{viewingItem.code}</span>
          <h3 id="pos-item-view-name">{viewingItem.name}</h3>
          <p>{viewingItem.description}</p>
          <span className={`pos-item-view__status ${viewingItem.status === 'ACTIVE' ? 'is-active' : ''}`}>
            {t(viewingItem.status === 'ACTIVE' ? 'pos.active' : 'pos.inactive')}
          </span>
        </div>
      </section>
    } title={t('pos.viewItem')} onClose={() => setViewingItem(null)} returnFocusTo={dialogTrigger.current} fields={[
      { label: t('pos.itemSource'), value: viewingItem.ownerName ?? t('pos.centralItemLibrary') },
      { label: t('pos.category'), value: viewingItem.categoryId === null ? t('pos.none') : categoryById.get(viewingItem.categoryId)?.name ?? t('pos.unavailableCategory') },
      { label: t('pos.itemQuantity'), value: viewingItem.itemQuantity.toLocaleString(undefined, { maximumFractionDigits: 3 }) },
      { label: t('pos.uomCode'), value: viewingItem.uomCode },
      { label: t('pos.productMode'), value: t(productLabels[viewingItem.productMode]) },
      { label: t('pos.barcode'), value: viewingItem.barcode },
      { label: t('pos.kitchenQueue'), value: viewingItem.kitchenQueue },
      { label: t('pos.longDescription'), value: viewingItem.longDescription, wide: true },
      { label: t('pos.shortDescription'), value: viewingItem.shortDescription, wide: true },
      { label: t('pos.kitchenDescription'), value: viewingItem.kitchenDescription, wide: true },
      { label: t('pos.weighingItem'), value: t(viewingItem.weighingItem ? 'pos.yes' : 'pos.no') },
      { label: t('pos.lotTracking'), value: t(viewingItem.lotTracking ? 'pos.yes' : 'pos.no') },
      { label: t('pos.openItem'), value: t(viewingItem.openItem ? (viewingItem.allowNameOverride ? 'pos.openNamePrice' : 'pos.openPriceOnly') : 'pos.no') },
    ]}>
      <section className="pos-details__prices"><h3>{t('pos.sellingPrices')}</h3><div className="pos-details__price-scroll"><table>
        <thead><tr><th scope="col">{t('pos.priceName')}</th><th scope="col">{t('pos.sellingPrice')}</th><th scope="col">{t('pos.default')}</th></tr></thead>
        <tbody>{viewingItem.prices.map(price => <tr key={price.id} className={price.isDefault ? "is-default" : undefined}><td>{price.priceName}</td><td>{price.sellingPrice.toFixed(2)}</td><td>{t(price.isDefault ? 'pos.yes' : 'pos.no')}</td></tr>)}</tbody>
      </table></div></section>
      <AssignmentDetails item={viewingItem} {...lookup} />
    </PosDetailsDialog> : null}

    {deleteTarget && <PosDetailsDialog
      className="pos-items__delete-dialog"
      role="alertdialog"
      icon={<IconTrash />}
      title={t('pos.deleteItemTitle')}
      fields={[]}
      busy={deleting}
      onClose={closeDelete}
      returnFocusTo={dialogTrigger.current}
      footer={<>
        <Button variant="secondary" disabled={deleting} onClick={closeDelete}>{t('pos.cancel')}</Button>
        <Button variant="danger" disabled={deleting || requiresRefresh || !items.some(item => item.id === deleteTarget.id && item.status === 'INACTIVE')} onClick={() => void confirmDelete()}>
          {t(deleting ? 'pos.deleting' : 'pos.deleteItem')}
        </Button>
      </>}
    >
      <p>{t('pos.removeNameCodeFromTheCatalogItsRecordAndPricesWillBeKept', { name: deleteTarget.name, code: deleteTarget.code })}</p>
      {deleteError && <div className="pos-items__error pos-list-recovery" role="alert">
        <span>{t(deleteError)}</span>
        {requiresRefresh && <Button variant="secondary" disabled={deleting} onClick={reloadList}>{t('pos.reloadList')}</Button>}
      </div>}
    </PosDetailsDialog>}

    {dialogOpen ? <div className="pos-items__scrim" onMouseDown={event => { if (event.target === event.currentTarget) closeDialog() }}>
      <section ref={dialogRef} tabIndex={-1} className="pos-items__dialog app-modal-template" role="dialog" aria-modal="true" aria-labelledby="item-dialog-title" aria-busy={saving}>
        <header><div><span className="pos-items__dialog-icon" aria-hidden="true">{editingItem ? '✎' : '+'}</span><h2 id="item-dialog-title">{editingItem ? t('pos.editItemDetails') : t('pos.addItem')}</h2></div><button type="button" disabled={saving} aria-label={t('pos.closeDialog')} onClick={closeDialog}><IconX /></button></header>
        <form id="pos-item-form" noValidate onSubmit={event => void saveItem(event)}>
          {!editingSharedItem && <div className="pos-items__field pos-items__field--category"><label htmlFor="pos-item-category">{t('pos.category')}</label><SelectField id="pos-item-category" label={t('pos.category')} value={draft.categoryId} options={categoryOptions} disabled={saving} aria-invalid={Boolean(fieldErrors.categoryId)} aria-describedby={fieldErrors.categoryId ? 'pos-item-category-error' : undefined} onChange={changeCategory} />{fieldMessage('categoryId', 'pos-item-category')}</div>}
          <div className="pos-items__field pos-items__field--id"><label htmlFor="pos-item-code">{t('pos.itemCode')} <b>*</b></label><div className="pos-code-field"><TextField {...fieldProps('code', 'pos-item-code')} required maxLength={50} disabled={saving} value={draft.code} onChange={event => patchDraft({ code: event.target.value })} placeholder={t('pos.codeExample', { code: codeExample })} />{!editingItem ? <Button variant="secondary" disabled={saving || requiresRefresh || codeGeneration.generating} aria-label={t('pos.generateItemCode')} onClick={() => generateCodeForCategory(draft.categoryId)}>{t(codeGeneration.generating ? 'pos.generatingCode' : 'pos.generateCode')}</Button> : null}</div>{fieldMessage('code', 'pos-item-code')}</div>
          <label className="pos-items__field--name"><span>{t('pos.itemName')} <b>*</b></span><TextField {...fieldProps('name', 'pos-item-name')} required maxLength={150} disabled={saving} value={draft.name} onChange={event => patchDraft({ name: event.target.value })} placeholder={t('pos.eGVanillaLatte')} />{fieldMessage('name', 'pos-item-name')}</label>
          <label className="pos-items__field--description"><span>{t('pos.description')} <b>*</b></span><TextField {...fieldProps('description', 'pos-item-description')} required maxLength={150} disabled={saving} value={draft.description} onChange={event => patchDraft({ description: event.target.value })} placeholder={t('pos.itemDescriptionPlaceholder')} />{fieldMessage('description', 'pos-item-description')}</label>
          <label className="pos-items__field--barcode"><span>{t('pos.barcode')}</span><TextField maxLength={50} disabled={saving} value={draft.barcode} onChange={event => patchDraft({ barcode: event.target.value })} placeholder={t('pos.scanOrEnterBarcode')} /></label>
          <label className="pos-items__field--uom"><span>{t('pos.uomCode')} <b>*</b></span><TextField {...fieldProps('uomCode', 'pos-item-uom')} required maxLength={20} disabled={saving} value={draft.uomCode} onChange={event => patchDraft({ uomCode: event.target.value })} placeholder={t('pos.eGCUP')} />{fieldMessage('uomCode', 'pos-item-uom')}</label>
          <label className="pos-items__field--quantity"><span>{t('pos.itemQuantity')} <b>*</b></span><TextField {...fieldProps('itemQuantity', 'pos-item-quantity')} required type="text" inputMode="decimal" maxLength={32} disabled={saving} value={draft.itemQuantity} onChange={event => patchDraft({ itemQuantity: event.target.value })} placeholder={t('pos.itemQuantityExample')} />{fieldMessage('itemQuantity', 'pos-item-quantity')}</label>
          <label className="pos-items__field--queue"><span>{t('pos.kitchenQueue')}</span><TextField maxLength={50} disabled={saving} value={draft.kitchenQueue} onChange={event => patchDraft({ kitchenQueue: event.target.value })} placeholder={t('pos.eGBEVERAGE')} /></label>
          <label className="pos-items__field--long-description"><span>{t('pos.longDescription')}</span><textarea rows={3} maxLength={255} disabled={saving} value={draft.longDescription} onChange={event => patchDraft({ longDescription: event.target.value })} /></label>
          <label className="pos-items__field--short-description"><span>{t('pos.shortDescription')}</span><textarea rows={2} maxLength={180} disabled={saving} value={draft.shortDescription} onChange={event => patchDraft({ shortDescription: event.target.value })} /></label>
          <label className="pos-items__field--kitchen-description"><span>{t('pos.kitchenDescription')}</span><textarea rows={2} maxLength={300} disabled={saving} value={draft.kitchenDescription} onChange={event => patchDraft({ kitchenDescription: event.target.value })} /></label>
          <div className="pos-items__sidebar">
            <section className="pos-photo-upload pos-items__upload" aria-labelledby="pos-item-photo-title">
              <h3 id="pos-item-photo-title"><label htmlFor="pos-item-image">{t('pos.itemImage')}</label></h3>
              <ItemPhoto large src={preview ?? (editingItem && !removePhoto ? photoUrl(editingItem) : undefined)} />
              {photoUploadFailed && <span role="alert">{t(removePhoto ? 'pos.imageRemoveFailed' : 'pos.itemImageFailed')}</span>}
              <small id="pos-item-formats">JPEG / PNG · 1 photo · 50 MB</small>
              <input id="pos-item-image" type="file" accept="image/jpeg,image/png" disabled={saving} aria-describedby="pos-item-formats"
                onChange={event => { if (event.target.files?.[0]) { setPhoto(event.target.files[0]); setRemovePhoto(false); setPhotoUploadFailed(false) } event.target.value = '' }} />
              {photo && <small>{photo.name}</small>}
              {photo && <Button variant="secondary" disabled={saving} onClick={() => { setPhoto(null); setPhotoUploadFailed(false) }}>{t('pos.clearItemImage')}</Button>}
              {editingItem && (editingItem.hasImage || removePhoto) && (removePhoto
                ? <Button variant="secondary" disabled={saving} onClick={() => { setRemovePhoto(false); setPhotoUploadFailed(false) }}>{t('pos.undoImageRemoval')}</Button>
                : <Button type="button" variant="secondary" disabled={saving} onClick={() => { setPhoto(null); setRemovePhoto(true); setPhotoUploadFailed(false) }}>{t('pos.removeImage')}</Button>)}
              {invalidPhoto && <small role="alert">{t('pos.categoryImageInvalid')}</small>}
            </section>
            <aside className="pos-items__settings">
              <h3>{t('pos.itemSettings')}</h3>
              {([['weighingItem', t('pos.weighingItem')], ['lotTracking', t('pos.lotTracking')], ['openItem', t('pos.openItem')]] as const).map(([field, label]) => <label className="pos-items__setting" key={field}><span>{label}</span><input type="checkbox" role="switch" aria-label={label} checked={draft[field]} disabled={saving || (field === 'openItem' && draft.productMode === 'CHOOSER')} onChange={event => patchDraft({ [field]: event.target.checked })} /></label>)}
              {draft.productMode === 'CHOOSER' && <small>{t('pos.chooserOpenConflict')}</small>}
              {draft.openItem && <div className="pos-items__field">
                <label htmlFor="open-item-fields">{t('pos.openEditable')}</label>
                <SelectField id="open-item-fields" label={t('pos.openEditable')} disabled={saving}
                  value={draft.allowNameOverride ? 'namePrice' : 'price'}
                  options={[{ value: 'price', label: t('pos.openPriceOnly') }, { value: 'namePrice', label: t('pos.openNamePrice') }]}
                  onChange={value => patchDraft({ allowNameOverride: value === 'namePrice' })} />
              </div>}
              {editingItem && !editingCompanyDetails ? <div className="pos-items__field"><label htmlFor="pos-item-form-status">{t('pos.status')}</label><SelectField id="pos-item-form-status" label={t('pos.itemStatus')} disabled={saving} value={draft.status} onChange={value => patchDraft({ status: value as ItemDraft['status'] })} options={[{ value: 'ACTIVE', label: t('pos.active') }, { value: 'INACTIVE', label: t('pos.inactive') }]} /></div> : null}
            </aside>
          </div>
          {!editingSharedItem && <ItemClassAssignments catalog={classCatalog} items={items} draft={draft} disabled={saving} onChange={patchDraft} {...lookup} />}
          {!editingCompanyDetails && <section className="pos-items__prices" aria-labelledby="pos-item-prices-title">
            <header><h3 id="pos-item-prices-title">{t('pos.sellingPrices')}</h3><Button variant="secondary" disabled={saving} onClick={addPrice}><IconPlus /> {t('pos.addPrice')}</Button></header>
            <div className="pos-items__price-head" aria-hidden="true"><span>{t('pos.priceName')}</span><span>{t('pos.sellingPrice')}</span><span>{t('pos.default')}</span><span /></div>
            {draft.prices.map((price, index) => <div className={`pos-items__price-row${price.isDefault ? ' is-default' : ''}`} key={price.key}>
              <div className="pos-items__price-field"><TextField {...fieldProps(`name-${price.key}`, `pos-item-price-${price.key}`)} aria-label={t('pos.priceNameNumber', { number: index + 1 })} required maxLength={50} disabled={saving} value={price.priceName} onChange={event => patchPrice(price.key, { priceName: event.target.value })} placeholder={t('pos.eGRegular')} />{fieldMessage(`name-${price.key}`, `pos-item-price-${price.key}`)}</div>
              <div className="pos-items__price-field"><TextField {...fieldProps(`amount-${price.key}`, `pos-item-amount-${price.key}`)} type="text" inputMode="decimal" aria-label={t('pos.sellingPriceNumber', { number: index + 1 })} required maxLength={32} disabled={saving || draft.productMode === 'CHOOSER'} value={draft.productMode === 'CHOOSER' ? '0.00' : price.amount} onChange={event => patchPrice(price.key, { amount: event.target.value })} placeholder="0.00" />{fieldMessage(`amount-${price.key}`, `pos-item-amount-${price.key}`)}</div>
              <label className="pos-items__default-choice"><input type="radio" name="pos-item-default-price" aria-label={t('pos.defaultPriceNumber', { number: index + 1 })} disabled={saving} checked={price.isDefault} onChange={() => setDraft(current => ({ ...current, prices: current.prices.map(row => ({ ...row, isDefault: row.key === price.key })) }))} /><span className="sr-only">{t('pos.default')}</span></label>
              <IconButton label={t('pos.removePriceNumber', { number: index + 1 })} variant="ghost" className="pos-items__remove-price" disabled={saving || draft.prices.length === 1} onClick={() => removePrice(price.key)}><IconTrash /></IconButton>
            </div>)}
          </section>}
          {formError ? <div className="pos-items__error pos-list-recovery" role="alert"><span>{t(formError, formErrorValues)}</span>{formNeedsReload ? <Button variant="secondary" disabled={saving} onClick={reloadList}>{t('pos.reloadList')}</Button> : null}</div> : null}
        </form>
        <footer className="pos-items__dialog-actions"><Button variant="secondary" disabled={saving} onClick={closeDialog}>{t(photoUploadFailed ? 'pos.close' : 'pos.cancel')}</Button><Button type="submit" form="pos-item-form" disabled={saving || waitingForClasses || !!invalidPhoto || requiresRefresh || codeGeneration.generating}>{saving ? t('pos.saving') : t('pos.saveItem')}</Button></footer>
      </section>
    </div> : null}
    {companyItem && <ItemCompanyDialog catalog={catalog} item={companyItem}
      onClose={() => setCompanyItem(null)} onSaved={() => {
        setCompanyItem(null)
        reloadList()
        setMessage('pos.itemSaved')
      }} />}
  </main>
}
