import { useTableLiveUpdates } from '../hooks/useTableLiveUpdates'
import { GlassFormDialog } from '@/components/ui/GlassFormDialog'
import { Button } from '@/components/ui/Button'
import { ApiError } from '@/services/httpClient'
import { createOrder, orderUnitRequests, type CreateOrderRequest } from '../services/orderService'
import { useLiveOrders } from '../hooks/useLiveOrders'
import { IconPencil, IconTrash } from '@/components/icons/Icons'
import { configureDraftLine, removeDraftLine, type OrderDraft } from '../services/orderLines'
import type { ModifierSelection } from '../services/itemCustomization'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { SidebarSelect } from '@/components/navigation/SidebarSelect'
import { ThemeToggle } from '@/components/ui/ThemeToggle'
import { LanguageToggle } from '@/components/ui/LanguageToggle'
import { useCompanyStore } from '@/stores/companyStore'
import { ScrollArea } from '@/components/ui/ScrollArea'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { usePosCatalog } from '../hooks/usePosCatalog'
import { fetchItems, isOpenItemPricingConflict, itemImagePath, type ItemResponse } from '../services/itemService'
import { fetchTables, type DiningTable } from '../services/tableService'
import { fetchItemCategories } from '../services/categoryService'
import { posOwnerKey, type PosCatalogContext } from '../services/posCatalogService'
import { SavedOrdersDialog } from '../components/SavedOrdersDialog'
import { CheckoutDialog } from '../components/CheckoutDialog'
import { PaymentSubmissionDialog } from '../components/PaymentSubmissionDialog'
import { pendingPayment, type PaymentIntent } from '../services/paymentSubmission'
import { TableTransferDialog } from '../components/TableTransferDialog'
import { ItemCustomizationDialog } from '../components/ItemCustomizationDialog'
import { CategoryBrowser } from '../components/CategoryBrowser'
import { categoriesWithItems, categoryNavigation, matchesCategory, type MenuCategory } from '../services/categoryNavigation'
import { tableSeats } from '../services/tableSeats'
import { usePosLayout } from '../services/posLayout'
import { useTablePositions } from '../hooks/useTablePositions'
import { useTableSize } from '../hooks/useTableSize'
import { useTableBackground } from '../hooks/useTableBackground'
import { TableBackgroundControls } from '../components/TableBackgroundControls'
import './PosFeDemoPage.css'

type Dish = { id: string; basePrice?: number; name: string; category: string; price: number; description: string; photo: string | undefined; source: ItemResponse; customization?: string; remark?: string; selection?: ModifierSelection }
type DishId = Dish['id']
type TableOrder = { draft: OrderDraft<Dish> }
type TableAction = 'add' | 'transfer' | 'checkout'
type PaymentReview = { intent: PaymentIntent; revision: string | null }

function recoverPayment(catalog: PosCatalogContext): PaymentReview | null {
  try {
    const intent = pendingPayment(catalog)
    return intent ? { intent, revision: null } : null
  } catch {
    // Submission also checks storage and blocks writes if recovery is unavailable.
    return null
  }
}
const tableActionLabels = { add: 'pos.addDishes', transfer: 'pos.transferPortions', checkout: 'pos.checkout' } as const

const emptyOrder: TableOrder = { draft: { quantities: {}, configured: {}, note: '' } }
const money = (cents: number) => `RM ${(cents / 100).toFixed(2)}`

function QuantityDialog({ name, quantity, onClose, onSave }: { name: string; quantity: number; onClose: () => void; onSave: (quantity: number) => void }) {
  const { t } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const [value, setValue] = useState(String(quantity))
  const valid = /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const element = dialog.current
    element?.showModal()
    return () => { element?.close(); previous?.focus() }
  }, [])
  return <dialog ref={dialog} className="waiter-demo__quantity-dialog" aria-labelledby="quantity-dialog-title" onCancel={event => { event.preventDefault(); onClose() }}>
    <form onSubmit={event => { event.preventDefault(); if (valid) onSave(Number(value)) }}>
      <h2 id="quantity-dialog-title">{t('pos.quickQuantity')}</h2><p>{name}</p>
      <label>{t('pos.quantity')}<input autoFocus type="number" inputMode="numeric" min="1" max={Number.MAX_SAFE_INTEGER} step="1" required value={value} onChange={event => setValue(event.target.value)} onFocus={event => event.target.select()} /></label>
      <div><button type="button" onClick={onClose}>{t('pos.cancel')}</button><button type="submit" disabled={!valid}>{t('pos.applyQuantity')}</button></div>
    </form>
  </dialog>
}

const DishPhoto = memo(function DishPhoto({ src, name }: { src: string | undefined; name: string }) {
  const [failed, setFailed] = useState(false)
  return <span className="waiter-demo__photo" aria-hidden="true">
    {!src || failed ? <span className="waiter-demo__photo-initial">{[...name.trim()][0]?.toUpperCase()}</span> : <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />}
  </span>
})

const DishCard = memo(function DishCard({ dish, ordered, selected, disabled, descriptions, onAdd }: {
  dish: Dish; ordered: number; selected: boolean; disabled: boolean; descriptions: boolean; onAdd: (dish: Dish) => void
}) {
  const { t } = useTranslation()
  return <button className="waiter-demo__dish" data-selected={selected} data-ordered={ordered > 0}
    aria-description={ordered ? t('pos.orderedQuantity', { count: ordered }) : undefined}
    type="button" disabled={disabled} onClick={() => onAdd(dish)}
    aria-label={t('pos.addDish', { name: dish.name, price: dish.source.openItem ? t('pos.openEditablePrice') : money(dish.price) })}>
    <DishPhoto src={dish.photo} name={dish.name} />
    <span className="waiter-demo__dish-info">
      <strong>{dish.name}</strong>
      {descriptions && <span className="waiter-demo__muted" title={dish.description}>{dish.description}</span>}
      <span className="waiter-demo__dish-bottom">{dish.source.openItem && !dish.price ? t('pos.openEnterPrice') : money(dish.price)}{dish.source.openItem && <span aria-hidden="true"><IconPencil /></span>}</span>
    </span>
    {ordered > 0 && <span className="waiter-demo__dish-quantity" aria-hidden="true">{ordered}</span>}
  </button>
})

export function PosFeDemoPage({ back, activeOwner }: { back?: ReactNode; activeOwner?: string }) {
  const { t } = useTranslation()
  const { catalog, loading, error, retry } = usePosCatalog()
  if (loading) return <div className="waiter-demo">{back}<p role="status">{t('pos.loadingMenu')}</p></div>
  if (error) return <div className="waiter-demo">{back}<p role="alert">{t('pos.menuLoadFailed')}</p><button onClick={retry}>{t('pos.retry')}</button></div>
  if (!catalog) return <div className="waiter-demo">{back}<p>{t('pos.selectMenuOwner')}</p></div>
  return <CatalogOrdering key={posOwnerKey(catalog) + ':' + catalog.catalogId} catalog={catalog} back={back} activeOwner={activeOwner} />
}

function CatalogOrdering({ catalog, back, activeOwner }: { catalog: PosCatalogContext; back?: ReactNode; activeOwner?: string }) {
  const catalogOwner = useCompanyStore(state => catalog.type === 'company'
    ? state.companies.find(company => company.value === catalog.id)?.label
    : state.groups.find(group => group.id.replace(/^group-/, '') === catalog.id)?.name)
  const restaurantName = activeOwner || catalogOwner
  const { t } = useTranslation()
  const [tableParams, setTableParams] = useSearchParams()
  const pendingKey = 'pos-pending-order:' + posOwnerKey(catalog) + ':' + catalog.catalogId
  const [pendingSubmission, setPendingSubmission] = useState<CreateOrderRequest | null>(() => {
    try { return JSON.parse(localStorage.getItem(pendingKey) || 'null') } catch { return null }
  })
  const [savingOrder, setSavingOrder] = useState(false)
  const savingRef = useRef(false)
  const [sendError, setSendError] = useState('')
  const orderLocked = savingOrder || !!pendingSubmission
  function rememberPending(request: CreateOrderRequest | null) {
    setPendingSubmission(request)
    try { if (request) localStorage.setItem(pendingKey, JSON.stringify(request)); else localStorage.removeItem(pendingKey) } catch { /* Keep in-memory retry data if storage is unavailable. */ }
  }
  const [transferTable, setTransferTable] = useState<{ source: DiningTable; wholeTable: boolean } | null>(null)
  const [selectedTableId, setSelectedTableId] = useState('')
  const lastTableTap = useRef<{ id: number; time: number } | null>(null)
  const [pendingTableAction, setPendingTableAction] = useState<TableAction | null>(null)
  const [checkoutTable, setCheckoutTable] = useState<(DiningTable & { expectedSession?: string }) | null>(null)
  const [review, setReview] = useState(() => recoverPayment(catalog))
  function startCheckout(source: DiningTable, expectedSession?: string) {
    const pending = recoverPayment(catalog)
    if (pending) setReview(pending)
    else setCheckoutTable({ ...source, expectedSession })
  }
  const [tableSearch] = useState('')
  const [orderOpen, setOrderOpen] = useState(true)
  const [savedOrdersOpen, setSavedOrdersOpen] = useState(false)
  const layout = usePosLayout(catalog)
  const [page, setPage] = useState(0)
  const [tables, setTables] = useState<DiningTable[]>([])
  const [tablesLoading, setTablesLoading] = useState(true)
  const [tablesError, setTablesError] = useState(false)
  const [reload, setReload] = useState(0)
  const [editingPositions, setEditingPositions] = useState(false)
  const [tableRevision, setTableRevision] = useState(0)
  useTableLiveUpdates(catalog, () => setTableRevision(value => value + 1))
  useEffect(() => {
    const controller = new AbortController()
    let retry: ReturnType<typeof setTimeout> | undefined
    fetchTables(catalog, controller.signal).then(rows => {
      if (controller.signal.aborted) return
      const activeTables = rows.filter(row => row.status === 'ACTIVE')
      setTables(activeTables)
      setTable(current => activeTables.some(row => String(row.id) === current) ? current : '')
      setTablesError(false)
    }).catch(() => {
      if (controller.signal.aborted) return
      setTablesError(true)
      retry = setTimeout(() => setTableRevision(value => value + 1), 5000)
    }).finally(() => {
      if (!controller.signal.aborted) setTablesLoading(false)
    })
    return () => { controller.abort(); clearTimeout(retry) }
  }, [catalog, tableRevision, reload])
  const tableBackground = useTableBackground(catalog)
  const tableSize = useTableSize(catalog)
  const floor = useTablePositions(catalog, tables.length, tableBackground.aspect, 164 * tableSize.percent / 100, !!tableBackground.image, editingPositions)
  const tableViewport = floor.viewport
  useEffect(() => {
    const element = tableViewport.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      const rect = element.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      try { sessionStorage.setItem('pos-table-viewport', JSON.stringify({ width: rect.width, height: rect.height, chromeHeight: window.innerHeight - rect.height })) } catch { /* Optional crop sizing hint. */ }
    })
    observer.observe(element)
    return () => observer.disconnect()
  })
  const selectedTable = tables.find(row => String(row.id) === selectedTableId)
  const [itemData, setItemData] = useState<ItemResponse[]>([])
  const [editingLine, setEditingLine] = useState<string | null>(null)
  const [selectedLine, setSelectedLine] = useState<string | null>(null)
  const [quantityDialogOpen, setQuantityDialogOpen] = useState(false)
  const [customizing, setCustomizing] = useState<Dish | null>(null)
  const [menu, setMenu] = useState<Dish[]>([])
  const [categories, setCategories] = useState<MenuCategory[]>([])
  const [menuLoading, setLoading] = useState(true)
  const [menuError, setError] = useState(false)
  const { orders: savedOrders, setOrders: setSavedOrders, refreshAfterPayment, loading: ordersLoading, error: ordersError } = useLiveOrders(catalog, reload)
  const loading = menuLoading || ordersLoading || tablesLoading
  const error = menuError || ordersError || tablesError
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(false)
    void Promise.all([fetchItems(catalog, controller.signal), fetchItemCategories(catalog, controller.signal)])
      .then(([items, groups]) => {
        if (controller.signal.aborted) return
        setItemData(items)
        const activeGroups = groups.filter(group => group.status === 'ACTIVE').sort((a, b) => a.displayOrder - b.displayOrder)
        const groupsById = new Map(activeGroups.map(group => [group.id, group]))
        const availableItems = items.filter(item => item.status === 'ACTIVE' && (item.categoryId === null || groupsById.has(item.categoryId)))
        const visibleGroups = categoriesWithItems(activeGroups, availableItems.map(item => item.categoryId))
        setCategories(visibleGroups.map(group => ({ id: String(group.id), name: group.name, parentId: group.parentId === null ? null : String(group.parentId) })))
        setCategory(current => visibleGroups.some(group => String(group.id) === current) ? current : '')
        setMenu(availableItems.map(item => ({
          source: item, id: String(item.id), name: item.name, category: item.categoryId === null ? '' : String(item.categoryId),
          price: Math.round(item.prices.find(price => price.isDefault)!.sellingPrice * 100),
          description: item.shortDescription || item.description,
          photo: item.hasImage ? itemImagePath(catalog, item.id) : undefined,
        })))
      }).catch(() => { if (!controller.signal.aborted) setError(true) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [catalog, reload])
  const [table, setTable] = useState(() => tableParams.get('table') ?? '')
  useEffect(() => { setTable(tableParams.get('table') ?? '') }, [tableParams])
  const [draftDestination, setDraftDestination] = useState<string | null>(null)
  function chooseTable(id: string) {
    if (id === table || orderLocked) return
    const draft = orders[table]?.draft
    if (id && table && draft && (Object.values(draft.quantities).some(quantity => (quantity ?? 0) > 0) || draft.note.trim())) {
      setDraftDestination(id)
      return
    }
    switchTable(id)
  }
  function switchTable(id: string) {
    setTable(id)
    setSavedOrdersOpen(false)
    setAnnouncement('')
    setTableParams(current => {
      const next = new URLSearchParams(current)
      if (id) next.set('table', id)
      else next.delete('table')
      return next
    }, { replace: true })
  }
  function runTableAction(action: TableAction, source: DiningTable) {
    if (loading || error || (action !== 'add' && orderLocked) || (action === 'transfer' && tables.length < 2)) return
    setPendingTableAction(null)
    if (action === 'checkout') {
      lastTableTap.current = null
      setSelectedTableId(String(source.id))
      startCheckout(source)
      return
    }
    setSelectedTableId('')
    if (action === 'add') chooseTable(String(source.id))
    else setTransferTable({ source, wholeTable: false })
  }
  function requestTableAction(action: TableAction) {
    if (editingPositions) return
    if (selectedTable) runTableAction(action, selectedTable)
    else setPendingTableAction(current => current === action ? null : action)
  }
  const [category, setCategory] = useState('')

  const [search, setSearch] = useState('')
  const [orders, setOrders] = useState<Partial<Record<string, TableOrder>>>({})
  const [announcement, setAnnouncement] = useState('')
  const unpaidOrders = useMemo(() => savedOrders.map(saved => ({
    ...saved, units: saved.units.filter(unit => unit.paymentStatus === 'UNPAID'),
  })).filter(saved => saved.units.length), [savedOrders])
  const tableSavedOrders = useMemo(() => unpaidOrders.map(saved => ({ ...saved, units: saved.units.filter(unit => String(unit.tableId) === table) })).filter(saved => saved.units.length > 0), [unpaidOrders, table])
  const occupiedTables = useMemo(() => new Set(unpaidOrders.flatMap(saved => saved.units.map(unit => unit.tableId))), [unpaidOrders])
  function tableState(id: number) {
    if (occupiedTables.has(id)) return 'ordered'
    const quantities = orders[String(id)]?.draft.quantities ?? {}
    return Object.values(quantities).some(quantity => (quantity ?? 0) > 0) ? 'draft' : 'open'
  }
  function resolveDraftSwitch(carry: boolean) {
    const destination = draftDestination
    if (!destination || orderLocked) return
    setOrders(current => {
      const source = current[table] ?? emptyOrder
      const target = current[destination] ?? emptyOrder
      let draft = target.draft
      if (carry) {
        draft = { quantities: { ...target.draft.quantities }, configured: { ...target.draft.configured }, note: [target.draft.note, source.draft.note].filter(Boolean).join('\n') }
        for (const [id, quantity] of Object.entries(source.draft.quantities)) {
          if (!quantity) continue
          const dish = source.draft.configured[id] ?? menu.find(item => item.id === id)
          if (draft.quantities[id] && dish) {
            const movedId = crypto.randomUUID()
            draft.quantities[movedId] = quantity
            draft.configured[movedId] = { ...dish, id: movedId }
          } else {
            draft.quantities[id] = (draft.quantities[id] ?? 0) + quantity
            if (dish && source.draft.configured[id]) draft.configured[id] = dish
          }
        }
      }
      return { ...current, [table]: emptyOrder, [destination]: { ...target, draft } }
    })
    setDraftDestination(null)
    switchTable(destination)
  }
  const order = orders[table] ?? emptyOrder
  const { quantities, configured } = order.draft
  const draftDishes = useMemo(() => {
    const lines = new Map<string, Dish>()
    for (const dish of menu) if (quantities[dish.id]) lines.set(dish.id, dish)
    for (const dish of Object.values(configured)) lines.set(dish.id, dish)
    return [...lines.values()]
  }, [menu, quantities, configured])
  const selectedDish = draftDishes.find(dish => dish.id === selectedLine)
  useEffect(() => { setSelectedLine(null); setQuantityDialogOpen(false); setCheckoutTable(null) }, [table])
  const count = draftDishes.reduce((sum, dish) => sum + (order.draft.quantities[dish.id] ?? 0), 0)
  const total = draftDishes.reduce((sum, dish) => sum + dish.price * (order.draft.quantities[dish.id] ?? 0), 0)
  const orderedQuantities = new Map<number, number>()
  for (const dish of draftDishes) orderedQuantities.set(dish.source.id, (orderedQuantities.get(dish.source.id) ?? 0) + (quantities[dish.id] ?? 0))
  const unpaidUnits = useMemo(() => tableSavedOrders.flatMap(saved => saved.units), [tableSavedOrders])
  const unpaidTotal = useMemo(() => unpaidUnits.reduce((sum, unit) => sum + Math.round(unit.price * 100), 0), [unpaidUnits])
  const query = search.trim().toLowerCase()

  const { descendantIds } = useMemo(() => categoryNavigation(categories, category), [categories, category])
  const dishes = useMemo(() => menu.filter((dish) =>
    matchesCategory(dish.category, category, false, descendantIds)
    && `${dish.source.code} ${dish.name} ${dish.description}`.toLowerCase().includes(query),
  ), [menu, category, descendantIds, query])

  useEffect(() => { setPage(0) }, [category, search, layout.columns, layout.rows])
  const pageCount = Math.max(1, Math.ceil(dishes.length / ((layout.columns * layout.rows))))
  const currentPage = Math.min(page, pageCount - 1)

  const updateOrder = useCallback((update: (current: TableOrder) => TableOrder) => {
    setOrders((current) => ({ ...current, [table]: update(current[table] ?? emptyOrder) }))
  }, [table])

  const changeQuantity = useCallback((id: DishId, delta: number) => {
    if (orderLocked) return
    setSavedOrdersOpen(false)
    setSelectedLine(id)
    if (delta > 0) setOrderOpen(true)
    updateOrder((current) => {
      const quantity = (current.draft.quantities[id] ?? 0) + delta
      if (quantity <= 0) return { ...current, draft: removeDraftLine(current.draft, id) }
      const quantities = { ...current.draft.quantities, [id]: quantity }
      return { ...current, draft: { ...current.draft, quantities } }
    })
    setAnnouncement('')
  }, [orderLocked, updateOrder])

  const addDish = useCallback((dish: Dish) => {
    if (orderLocked) return
    if (dish.source.openItem || dish.source.classAssignments.length) {
      setEditingLine(null)
      setCustomizing(dish)
    } else changeQuantity(dish.id, 1)
  }, [orderLocked, changeQuantity])

  function setQuantity(quantity: number) {
    if (orderLocked || !selectedDish) return
    setSavedOrdersOpen(false)
    updateOrder(current => {
      if (!current.draft.quantities[selectedDish.id]) return current
      return { ...current, draft: { ...current.draft, quantities: { ...current.draft.quantities, [selectedDish.id]: quantity } } }
    })
    setAnnouncement('')
  }

  function updateSelectedRemark(remark: string) {
    if (orderLocked || !selectedDish) return
    // Give this table's edited line its own identity so other drafts stay intact.
    const prefix = `remark-line:${table}:`
    const id = selectedDish.source.openItem || selectedDish.id.startsWith(prefix) ? selectedDish.id : prefix + crypto.randomUUID()
    updateOrder(current => {
      const quantity = current.draft.quantities[selectedDish.id]
      if (!quantity) return current
      return { ...current, draft: configureDraftLine(current.draft, selectedDish.id, { ...selectedDish, id, remark }, quantity) }
    })
    setSelectedLine(id)
    setAnnouncement('')
  }

  async function sendOrder() {
    if (savingRef.current || loading || error || (!pendingSubmission && (!count || !table))) return
    savingRef.current = true
    setSavingOrder(true); setSendError('')
    let request = pendingSubmission
    try {
      if (!request) {
        request = { requestKey: crypto.randomUUID(), tableId: Number(table), note: order.draft.note.trim(),
          units: orderUnitRequests(draftDishes.map(dish => ({ ...dish, quantity: order.draft.quantities[dish.id] ?? 0 }))) }
        rememberPending(request)
      }
      const saved = await createOrder(catalog, request)
      setSavedOrders(current => [...current.filter(row => row.id !== saved.id), saved])
      // The cashier may have switched tables while this request was in flight.
      const submittedTable = String(request.tableId)
      setOrders(current => {
        const next = { ...current }
        delete next[submittedTable]
        return next
      })
      rememberPending(null)
      setAnnouncement(t('pos.orderSaved', { count: saved.units.length }))
    } catch (failure) {
      if (failure instanceof ApiError && failure.status && failure.status >= 400 && failure.status < 500) rememberPending(null)
      setSendError(isOpenItemPricingConflict(failure) ? t('pos.openItemPricingChanged')
        : failure instanceof Error ? failure.message : t('pos.orderSaveFailed'))
    } finally { savingRef.current = false; setSavingOrder(false) }
  }

  const orderingTable = tables.find(row => String(row.id) === table)
  const paidTable = tables.find(row => row.id === review?.intent.request.tableId)
  // Refresh the snapshot only when this table's saved portions change.
  const trackedTableId = review?.intent.request.tableId ?? checkoutTable?.id
  const checkoutVersions = trackedTableId ? unpaidOrders.flatMap(saved => saved.units
    .filter(unit => unit.tableId === trackedTableId)
    .map(unit => unit.id + ':' + unit.version)).sort().join(',') : ''
  const checkoutDialog = <>
    {checkoutTable && <CheckoutDialog catalog={catalog} table={checkoutTable}
      key={checkoutTable.id} revision={checkoutVersions} reviewing={!!review} expectedSession={checkoutTable.expectedSession}
      onReview={intent => setReview(recoverPayment(catalog) ?? { intent, revision: checkoutVersions })}
      hasDraft={Object.values(orders[String(checkoutTable.id)]?.draft.quantities ?? {}).some(quantity => (quantity ?? 0) > 0)}
      onClose={() => setCheckoutTable(null)} />}
    {review && <PaymentSubmissionDialog catalog={catalog} intent={review.intent}
      recovered={review.revision === null} stale={review.revision !== checkoutVersions}
      onBack={() => setReview(null)} onClose={() => { setReview(null); setCheckoutTable(null) }}
      revision={checkoutVersions}
      onPaid={receipt => { setCheckoutTable(null); refreshAfterPayment(receipt) }}
      onTables={() => { setReview(null); setSelectedTableId(''); switchTable('') }}
      onContinue={paidTable ? () => { setReview(null); startCheckout(paidTable, review.intent.request.sessionId) } : undefined} />}
  </>

  if (!table) return (
    <div className="waiter-demo waiter-demo--tables" data-background={Boolean(tableBackground.image)}>
      {checkoutDialog}
      {transferTable && <TableTransferDialog catalog={catalog} source={transferTable.source} tables={tables} wholeTable={transferTable.wholeTable} onOrdersChange={setSavedOrders} onClose={() => setTransferTable(null)} />}
      <header className="waiter-demo__header">
        <div className="waiter-demo__identity">{back}<div><strong>{restaurantName || '—'}</strong><span>{t('pos.chooseTable', { defaultValue: 'Select a table' })}</span></div></div>
        <div className="waiter-demo__header-actions">
          <LanguageToggle /><ThemeToggle />
        </div>
      </header>
      <main ref={tableViewport} className="waiter-tables">
        <div className="waiter-tables__alerts">
          {tableBackground.error && <p role="alert">{t(tableBackground.error)}</p>}
          {floor.saveFailed && <p role="alert">{t('pos.tableLayoutSaveFailed')}</p>}
          {floor.loadFailed && <p role="alert">{t('pos.tableLayoutLoadFailed')} <button type="button" onClick={floor.retry}>{t('pos.retry')}</button></p>}
        </div>
        {/* <div className="waiter-tables__toolbar"><div><h1>{t('pos.tables', { defaultValue: 'Tables' })}</h1><p>{t('pos.chooseTableHint', { defaultValue: 'Choose a table to start or continue an order.' })}</p></div>
          <input type="search" value={tableSearch} onChange={event => setTableSearch(event.target.value)} placeholder={t('pos.searchTables', { defaultValue: 'Search tables…' })} aria-label={t('pos.searchTables', { defaultValue: 'Search tables…' })} />
        </div> */}
        {loading ? <p role="status">{t('pos.loadingTables', { defaultValue: 'Loading tables…' })}</p>
          : error ? <p role="alert">{t('pos.tablesLoadFailed')} <button onClick={() => setReload(value => value + 1)}>{t('pos.retry')}</button></p>
          : <div className="waiter-tables__canvas-frame" style={{ width: floor.width * floor.scale, height: floor.height * floor.scale }}>
            <div ref={floor.area} className="waiter-tables__grid waiter-tables__floor" data-editing={editingPositions} style={{ ...tableBackground.style, width: floor.width, height: floor.height, transform: `scale(${floor.scale})` }}>
            {tables.filter(row => row.name.toLowerCase().includes(tableSearch.trim().toLowerCase())).map(row => {
              const state = tableState(row.id)
              const index = tables.findIndex(table => table.id === row.id)
              return <div className="waiter-tables__tile" key={row.id} style={floor.position(String(row.id), index)}
                onPointerDown={event => { if (editingPositions && !floor.saving) floor.start(event, String(row.id)) }}
                onPointerMove={event => { if (editingPositions && !floor.saving) floor.move(event) }}
                onPointerUp={event => floor.end(event)} onPointerCancel={event => floor.end(event, true)}
                onKeyDown={event => {
                  if (!editingPositions || floor.saving) return
                  const offsets: Record<string, [number, number]> = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }
                  const offset = offsets[event.key]
                  if (offset) { event.preventDefault(); floor.nudge(String(row.id), index, ...offset) }
                }}><button className="waiter-tables__card" data-state={state} aria-pressed={selectedTableId === String(row.id)} onClick={event => {
                if (editingPositions || transferTable) { lastTableTap.current = null; return }
                if (pendingTableAction) {
                  lastTableTap.current = null
                  runTableAction(pendingTableAction, row)
                  return
                }
                const now = performance.now()
                const previous = lastTableTap.current
                if (event.detail !== 0 && previous?.id === row.id && now - previous.time <= 450) {
                  lastTableTap.current = null
                  runTableAction('add', row)
                } else {
                  lastTableTap.current = event.detail !== 0 ? { id: row.id, time: now } : null
                  setSelectedTableId(String(row.id))
                }
              }} style={{ transform: `scale(${tableSize.percent / 100})`, transformOrigin: 'top left', width: 164, height: 164 }}>
                <span className="waiter-tables__plan" data-shape={row.shape === 'ROUND' ? 'round' : 'square'}>
                  <svg className="waiter-tables__chairs" viewBox="0 0 136 136" aria-hidden="true">
                    {tableSeats(row.seats, row.shape ?? 'SQUARE').map((seat, index) => <rect key={index} x={-seat.width / 2} y="-3" width={seat.width} height="6" rx="2" transform={`translate(${seat.x} ${seat.y}) rotate(${seat.rotation})`} />)}
                  </svg>
                  <span className="waiter-tables__desk"><strong>{row.name}</strong></span>
                </span>
              </button>
              </div>
            })}
            </div>
          </div>}
        {!loading && !error && !tables.some(row => row.name.toLowerCase().includes(tableSearch.trim().toLowerCase())) && <p className="waiter-tables__empty">{t('pos.noTablesFound', { defaultValue: 'No tables found.' })}</p>}
      </main>
      <footer className="waiter-tables__actions" aria-label={t('pos.tableOperations')}>
        <p role="status">{pendingTableAction ? t('pos.selectTableForPendingAction', { action: t(tableActionLabels[pendingTableAction]) }) : selectedTable ? t('pos.selectedTableName', { name: selectedTable.name }) : t('pos.tableActionHint')}</p>
        <div className="waiter-tables__action-buttons">
          <button type="button" disabled={editingPositions || loading || error || !tables.length}
            aria-pressed={pendingTableAction === 'add'} onClick={() => requestTableAction('add')}>
            {t('pos.addDishes')}
          </button>
          <button type="button" disabled={editingPositions || orderLocked || loading || error || tables.length < 2}
            aria-pressed={pendingTableAction === 'transfer'} onClick={() => requestTableAction('transfer')}>
            {t('pos.transferPortions')}
          </button>
          <button type="button" aria-pressed={editingPositions} disabled={loading || error || floor.loading || floor.saving || floor.loadFailed || !!transferTable} onClick={async () => {
            if (editingPositions) { if (await floor.persist()) setEditingPositions(false) }
            else { setEditingPositions(true); setPendingTableAction(null) }
          }}>{t(floor.saving ? 'pos.savingTableLayout' : editingPositions ? 'pos.finishTableLayout' : 'pos.editTableLayout')}</button>
          {editingPositions && <button type="button" disabled={floor.saving} onClick={() => { floor.reset(); setEditingPositions(false) }}>{t('pos.cancel')}</button>}
          {editingPositions && <button type="button" disabled={floor.saving} onClick={floor.reset}>{t('pos.resetTableLayout')}</button>}
          {editingPositions && <TableBackgroundControls background={tableBackground} />}
          {!editingPositions && <button type="button" className="waiter-tables__payment" aria-haspopup="dialog"
            disabled={orderLocked || loading || error || !tables.length}
            aria-pressed={pendingTableAction === 'checkout'} onClick={() => requestTableAction('checkout')}>
            {t('pos.checkout')}
          </button>}
        </div>
      </footer>
    </div>
  )

  return (
    <div className="waiter-demo waiter-demo--ordering">
      <GlassFormDialog className="draft-switch-dialog" open={draftDestination !== null} title={t('pos.switchDraftTitle', { defaultValue: '切换桌台' })} hideConfirm onConfirm={() => {}} onCancel={() => setDraftDestination(null)} cancelLabel={t('pos.cancel', { defaultValue: '取消' })} description={<div className="draft-switch__content">
        <div className="draft-switch__route"><strong>{tables.find(row => String(row.id) === table)?.name ?? table}</strong><span aria-hidden="true">→</span><strong>{tables.find(row => String(row.id) === draftDestination)?.name ?? draftDestination}</strong></div>
        <p>{t('pos.switchDraftSummary', { defaultValue: '当前有 {{count}} 份菜品尚未送单，请选择如何处理草稿。', count })}</p>
        <p className="draft-switch__hint">{t('pos.switchDraftHint', { defaultValue: '带到新桌台会保留菜品和备注，并合并目标桌已有的草稿；清除后将无法恢复。' })}</p>
      </div>} actionsAfterCancel={<>
          <Button variant="danger" onClick={() => resolveDraftSwitch(false)}>{t('pos.clearDraftAndSwitch', { defaultValue: '清除并换桌' })}</Button>
          <Button className="draft-switch__carry" onClick={() => resolveDraftSwitch(true)}>{t('pos.carryDraftAndSwitch', { defaultValue: '带到新桌台' })}</Button>
      </>} />
      {quantityDialogOpen && selectedDish && !orderLocked && <QuantityDialog name={selectedDish.name} quantity={order.draft.quantities[selectedDish.id] ?? 1} onClose={() => setQuantityDialogOpen(false)} onSave={quantity => { setQuantity(quantity); setQuantityDialogOpen(false) }} />}
      {transferTable && <TableTransferDialog catalog={catalog} source={transferTable.source} tables={tables} wholeTable={transferTable.wholeTable} onOrdersChange={setSavedOrders} onClose={() => setTransferTable(null)} />}
      {customizing && <ItemCustomizationDialog showImages={layout.display === 'image'} key={customizing.id} item={customizing.source} items={itemData} catalog={catalog} initialRemark={customizing.remark} initialName={customizing.name} initialBasePrice={customizing.basePrice} initialSelection={customizing.selection} initialQuantity={editingLine ? order.draft.quantities[editingLine] ?? 1 : 1} editing={!!editingLine} onClose={() => { setCustomizing(null); setEditingLine(null) }} onAdd={(result, quantity, remark) => {
        // Open lines keep their own identity, including across tables and edits.
        const baseId = customizing.source.classAssignments.length ? 'custom:' + result.key : String(customizing.source.id)
        const id = customizing.source.openItem ? (editingLine ?? 'open:' + crypto.randomUUID())
          : remark ? baseId + ':remark:' + JSON.stringify(remark) : baseId
        const dish = { ...customizing, id, remark, name: result.name, basePrice: result.basePrice, price: result.price, customization: result.labels.join('\n'), selection: result.selection }
        updateOrder(current => ({ ...current, draft: configureDraftLine(current.draft, editingLine, dish, quantity) }))
        setOrderOpen(true)
        setSelectedLine(id)
        setSavedOrdersOpen(false)
        setAnnouncement('')
        setEditingLine(null)
        setCustomizing(null)
      }} />}
      <header className="waiter-demo__header">
        <div className="waiter-demo__identity">
          <button className="waiter-demo__back" onClick={() => chooseTable('')}>← {t('pos.tables', { defaultValue: 'Tables' })}</button>
          <span className="waiter-demo__logo" aria-hidden="true">♨</span>
          <div><strong>{restaurantName || '—'}</strong><span>{t('pos.waiterOrdering')}</span></div>
        </div>

        <input className="waiter-demo__header-search" type="search" aria-label={t('pos.searchDishes')} placeholder={t('pos.searchDishesPlaceholder')} value={search} onChange={(event) => setSearch(event.target.value)} />
        <div className="waiter-demo__header-actions">
          <LanguageToggle />
          <ThemeToggle />
        </div>
      </header>

      <main className="waiter-demo__workspace" data-order-open={orderOpen} data-category-position={layout.categoryPosition} data-category-display={layout.categoryDisplay} data-total-side={layout.side} data-display={layout.display} data-descriptions={layout.descriptions} style={{ '--pos-font-size': layout.fontSize + 'px', '--pos-columns': layout.columns, '--pos-rows': layout.rows } as CSSProperties}>
        <section className="waiter-demo__menu" aria-label={t('pos.menu')}>
          <CategoryBrowser categories={categories} selected={category} position={layout.categoryPosition} showImages={layout.categoryDisplay === 'image'} catalog={catalog} onSelect={setCategory} />
          <div className="waiter-demo__menu-scroll" data-empty={!loading && !error && dishes.length === 0} role="region" aria-label={t('pos.dishes')}>
            <div className="waiter-demo__dishes">
              {dishes.slice(currentPage * (layout.columns * layout.rows), (currentPage + 1) * (layout.columns * layout.rows)).map(dish => (
                <DishCard key={'item-' + dish.id} dish={dish} ordered={orderedQuantities.get(dish.source.id) ?? 0}
                  selected={selectedDish?.source.id === dish.source.id} disabled={!table || loading || error || orderLocked}
                  descriptions={layout.descriptions} onAdd={addDish} />
              ))}
            </div>
            {pageCount > 1 && <nav className="waiter-demo__pagination" aria-label={t('pos.itemPages')}><button disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>←</button><span>{currentPage + 1} / {pageCount}</span><button disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}>→</button></nav>}
            {loading && <p role="status">{t('pos.loadingMenu')}</p>}
            {error && <p role="alert">{t('pos.menuLoadFailed')} <button onClick={() => setReload(value => value + 1)}>{t('pos.retry')}</button></p>}
            {!loading && !error && dishes.length === 0 && <p className="waiter-demo__muted waiter-demo__no-dishes" role="status">{t('pos.noMatchingDishes')}</p>}
          </div>
        </section>

        <aside id="waiter-order-panel" className="waiter-demo__order" aria-label={t('pos.order')}>
          <button type="button" className="waiter-demo__order-toggle" aria-label={orderOpen ? t('pos.hideOrder', { defaultValue: 'Hide order' }) : t('pos.showOrder', { defaultValue: 'Show order' })} title={orderOpen ? t('pos.hideOrder', { defaultValue: 'Hide order' }) : t('pos.showOrder', { defaultValue: 'Show order' })} aria-expanded={orderOpen} aria-controls="waiter-order-panel" onClick={() => setOrderOpen(open => !open)}>
            <span aria-hidden="true">{(layout.side === 'left') === orderOpen ? '‹' : '›'}</span>
          </button>
          {savedOrdersOpen ? <SavedOrdersDialog items={itemData} inline catalog={catalog} onOrdersChange={setSavedOrders} tableName={tables.find(row => String(row.id) === table)?.name ?? '—'} orders={tableSavedOrders} onClose={() => setSavedOrdersOpen(false)} /> : <>
          <div className="waiter-demo__order-head">
            <div className="waiter-demo__table-heading"><div id="waiter-order-heading">
              <SidebarSelect id="waiter-table-select" className="waiter-demo__table-picker" label={t('pos.chooseTable')} hideLabel menuPortal scrollSelectedIntoView
                disabled={!tables.length || loading || error} value={table}
                onChange={chooseTable}
                options={tables.length ? tables.map(row => {
                  const number = String(row.id)
                  const status = t('pos.tableState.' + tableState(row.id))
                  return { value: number, label: row.name + ' · ' + status }
                }) : [{ value: '', label: t('pos.noActiveTables') }]}
              />
            </div><p>{t('pos.currentOrder')}</p></div>
            <span className="waiter-demo__count">{t('pos.portionCount', { count })}</span>
          </div>
          <ScrollArea className="waiter-demo__order-content" role="region" aria-label={t('pos.orderDetails')} tabIndex={0}>
            {draftDishes.length === 0 ? (
              <div className="waiter-demo__empty"><strong>{t('pos.noDishesQueued')}</strong><span>{t('pos.addDishHint')}</span></div>
            ) : (
              <ul className="waiter-demo__lines">
                {draftDishes.map((dish) => {
                  const quantity = order.draft.quantities[dish.id] ?? 0
                  return (
                    <li key={dish.id} data-selected={selectedDish?.id === dish.id} onClick={event => {
                      if (orderLocked || (event.target instanceof Element && event.target.closest('button'))) return
                      setSelectedLine(dish.id)
                    }}>
                      <button type="button" className="waiter-demo__line-select" disabled={orderLocked} aria-pressed={selectedDish?.id === dish.id} aria-label={t('pos.selectQuantityLine', { name: dish.name })} onClick={() => setSelectedLine(dish.id)}><strong>{dish.name}</strong><small className="waiter-demo__line-quantity">{quantity} × {money(dish.price)}</small>{dish.remark && <small className="waiter-demo__modifiers">{t('pos.foodRemark')}: {dish.remark}</small>}{dish.customization && <small className="waiter-demo__modifiers">{dish.customization}</small>}</button>
                      <span className="waiter-demo__line-total">{money(dish.price * quantity)}</span>
                      <div className="waiter-demo__line-actions">
                        <button type="button" disabled={orderLocked} aria-label={t('pos.editOrderLine', { name: dish.name })} title={t('pos.editOrderLine', { name: dish.name })} onClick={() => { setEditingLine(dish.id); setCustomizing(dish) }}><IconPencil /></button>
                        <button type="button" disabled={orderLocked} aria-label={t('pos.deleteOrderLine', { name: dish.name })} title={t('pos.deleteOrderLine', { name: dish.name })} onClick={() => {
                          updateOrder(current => ({ ...current, draft: removeDraftLine(current.draft, dish.id) }))
                          setAnnouncement('')
                        }}><IconTrash /></button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </ScrollArea>
          <div className="waiter-demo__quantity-keys" role="group" aria-label={t('pos.quickQuantity')}>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(quantity => <button type="button" key={quantity}
              disabled={!selectedDish || orderLocked || loading || error}
              aria-pressed={!!selectedDish && order.draft.quantities[selectedDish.id] === quantity}
              aria-label={t('pos.setItemQuantity', { name: selectedDish?.name ?? '', quantity })}
              onClick={() => setQuantity(quantity)}>{quantity}</button>)}
            <button type="button" data-key="increase" disabled={!selectedDish || orderLocked || loading || error} aria-label={t('pos.increaseQuantity')} onClick={() => selectedDish && changeQuantity(selectedDish.id, 1)}>+</button>
            <button type="button" data-key="decrease" disabled={!selectedDish || orderLocked || loading || error} aria-label={t('pos.decreaseQuantity')} onClick={() => selectedDish && changeQuantity(selectedDish.id, -1)}>−</button>
            <button type="button" data-key="more" disabled={!selectedDish || orderLocked || loading || error} onClick={() => setQuantityDialogOpen(true)}>{t('pos.moreQuantity')}</button>
          </div>
          <div className="waiter-demo__order-footer">
            {selectedDish && <label className="waiter-demo__item-remark">
              <span>{t('pos.foodRemark')} · {selectedDish.name}</span>
              <textarea rows={1} maxLength={500} disabled={orderLocked} value={selectedDish.remark ?? ''} placeholder={t('pos.foodRemarkPlaceholder')} onChange={event => updateSelectedRemark(event.target.value)} />
            </label>}
            {/* <label className="waiter-demo__note">
              {t('pos.kitchenNote')}
              <textarea disabled={orderLocked} rows={2} maxLength={250} value={order.draft.note} placeholder={t('pos.kitchenNotePlaceholder')} onChange={(event) => {
                const note = event.target.value
                updateOrder((current) => ({ ...current, draft: { ...current.draft, note } }))
              }} />
            </label> */}
            <p className="waiter-demo__notice" role="status">{announcement}</p>
            {sendError && <p role="alert">{sendError}</p>}
            {pendingSubmission && <p role="status">{t('pos.orderRetryHint')}</p>}
            <div><span>{t('pos.draftSubtotal')}</span><strong>{money(total)}</strong></div>
            <button type="button" disabled={savingOrder || (!pendingSubmission && count === 0) || !table || loading || error} onClick={sendOrder}>{t(savingOrder ? 'pos.savingOrder' : pendingSubmission ? 'pos.retrySaveOrder' : 'pos.saveAndSendOrder')} <span aria-hidden="true"></span></button>
          </div>
          </>}
        </aside>
      </main>
      <footer className="waiter-tables__actions" aria-label={t('pos.tableOperations')}>
        <div className="waiter-tables__action-buttons">
          <button type="button" onClick={() => chooseTable('')}>{t('pos.tables')}</button>
          <button type="button" aria-expanded={savedOrdersOpen} aria-controls="waiter-saved-orders"
            aria-pressed={savedOrdersOpen} onClick={() => { setSavedOrdersOpen(open => !open); setOrderOpen(true) }}>{t(savedOrdersOpen ? 'pos.currentOrder' : 'pos.savedOrders')}{!savedOrdersOpen && unpaidUnits.length > 0 && ` (${unpaidUnits.length})`}</button>
          <button type="button" disabled={orderLocked || loading || error || tables.length < 2 || !tables.some(row => String(row.id) === table)}
            onClick={() => {
              const source = tables.find(row => String(row.id) === table)
              if (source) setTransferTable({ source, wholeTable: false })
            }}>{t('pos.transferPortions')}</button>
          <button type="button" disabled={orderLocked || loading || error || tables.length < 2 || !unpaidUnits.length}
            onClick={() => {
              const source = tables.find(row => String(row.id) === table)
              if (source) setTransferTable({ source, wholeTable: true })
            }}>{t('pos.transferWholeTable')}</button>
          <span className="waiter-tables__action-divider" aria-hidden="true" />
          <button type="button" disabled title={t('pos.featureUnavailable')}>{t('pos.separateBill')}</button>
          <button type="button" disabled title={t('pos.featureUnavailable')}>{t('pos.discountBill')}</button>
          <button type="button" disabled title={t('pos.featureUnavailable')}>{t('pos.printBill')}</button>
          <button type="button" disabled={loading || error || !unpaidUnits.length} aria-controls="waiter-saved-orders"
            onClick={() => { setSavedOrdersOpen(true); setOrderOpen(true) }}>{t('pos.voidPortion')}</button>
          <button type="button" className="waiter-tables__payment" aria-haspopup="dialog"
            disabled={!orderingTable || orderLocked || loading || error || !unpaidUnits.length}
            title={!unpaidUnits.length ? t('pos.checkoutEmpty') : undefined}
            onClick={() => orderingTable && startCheckout(orderingTable)}>
            {t('pos.checkout')}<small>{money(unpaidTotal)}</small>
          </button>
        </div>
      </footer>
      {checkoutDialog}
    </div>
  )
}
