import { ApiError } from '@/services/httpClient'
import { createOrder, fetchOrders, orderUnitRequests, type SavedOrder, type CreateOrderRequest } from '../services/orderService'
import { IconPencil, IconTrash } from '@/components/icons/Icons'
import { replaceDraftLine } from '../services/orderLines'
import type { ModifierSelection } from '../services/itemCustomization'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { SidebarSelect } from '@/components/navigation/SidebarSelect'
import { ThemeToggle } from '@/components/ui/ThemeToggle'
import { LanguageToggle } from '@/components/ui/LanguageToggle'
import { useCompanyStore } from '@/stores/companyStore'
import { ScrollArea } from '@/components/ui/ScrollArea'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { usePosCatalog } from '../hooks/usePosCatalog'
import { fetchItems, itemImagePath, type ItemResponse } from '../services/itemService'
import { fetchTables, type DiningTable } from '../services/tableService'
import { categoryImagePath, fetchCategories } from '../services/categoryService'
import { posOwnerKey, type PosCatalogContext } from '../services/posCatalogService'
import { TableTransferDialog } from '../components/TableTransferDialog'
import { ItemCustomizationDialog } from '../components/ItemCustomizationDialog'
import { CategoryBrowser } from '../components/CategoryBrowser'
import { type MenuCategory } from '../services/categoryNavigation'
import { tableSeats } from '../services/tableSeats'
import { usePosLayout } from '../services/posLayout'
import './PosFeDemoPage.css'

type Dish = { id: string; name: string; category: string; price: number; description: string; photo: string | undefined; source: ItemResponse; customization?: string; selection?: ModifierSelection }
type DishId = Dish['id']
type Quantities = Partial<Record<DishId, number>>
type Ticket = { quantities: Quantities; note: string }
type TableOrder = { draft: Ticket }

const emptyOrder: TableOrder = { draft: { quantities: {}, note: '' } }
const money = (cents: number) => `RM ${(cents / 100).toFixed(2)}`

function DishPhoto({ src, category = false }: { src: string | undefined; category?: boolean }) {
  const [failed, setFailed] = useState(false)
  if (category && failed) return null
  return <span className={category ? 'waiter-demo__category-photo' : 'waiter-demo__photo'} aria-hidden="true">
    {!src || failed ? '🍴' : <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />}
  </span>
}

export function PosFeDemoPage({ back }: { back?: ReactNode }) {
  const { t } = useTranslation()
  const { catalog, loading, error, retry } = usePosCatalog()
  if (loading) return <div className="waiter-demo">{back}<p role="status">{t('pos.loadingMenu')}</p></div>
  if (error) return <div className="waiter-demo">{back}<p role="alert">{t('pos.menuLoadFailed')}</p><button onClick={retry}>{t('pos.retry')}</button></div>
  if (!catalog) return <div className="waiter-demo">{back}<p>{t('pos.selectMenuOwner')}</p></div>
  return <CatalogOrdering key={posOwnerKey(catalog) + ':' + catalog.catalogId} catalog={catalog} back={back} />
}

function CatalogOrdering({ catalog, back }: { catalog: PosCatalogContext; back?: ReactNode }) {
  const restaurantName = useCompanyStore(state => catalog.type === 'company'
    ? state.companies.find(company => company.value === catalog.id)?.label
    : state.groups.find(group => group.id.replace(/^group-/, '') === catalog.id)?.name)
  const { t } = useTranslation()
  const [tableParams, setTableParams] = useSearchParams()
  const pendingKey = 'pos-pending-order:' + posOwnerKey(catalog) + ':' + catalog.catalogId
  const [pendingSubmission, setPendingSubmission] = useState<CreateOrderRequest | null>(() => {
    try { return JSON.parse(localStorage.getItem(pendingKey) || 'null') } catch { return null }
  })
  const [savingOrder, setSavingOrder] = useState(false)
  const savingRef = useRef(false)
  const [sendError, setSendError] = useState('')
  const [savedOrders, setSavedOrders] = useState<SavedOrder[]>([])
  const orderLocked = savingOrder || !!pendingSubmission
  function rememberPending(request: CreateOrderRequest | null) {
    setPendingSubmission(request)
    try { if (request) localStorage.setItem(pendingKey, JSON.stringify(request)); else localStorage.removeItem(pendingKey) } catch { /* Keep in-memory retry data if storage is unavailable. */ }
  }
  const [transferTable, setTransferTable] = useState<{ source: DiningTable; wholeTable: boolean } | null>(null)
  const [tableSearch, setTableSearch] = useState('')
  const [orderOpen, setOrderOpen] = useState(true)
  const layout = usePosLayout(catalog)
  const [page, setPage] = useState(0)
  const [tables, setTables] = useState<DiningTable[]>([])
  const [itemData, setItemData] = useState<ItemResponse[]>([])
  const [editingLine, setEditingLine] = useState<string | null>(null)
  const [customizing, setCustomizing] = useState<Dish | null>(null)
  const [configured, setConfigured] = useState<Record<string, Dish>>({})
  const [menu, setMenu] = useState<Dish[]>([])
  const [categories, setCategories] = useState<MenuCategory[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(false)
    void Promise.all([fetchItems(catalog, controller.signal), fetchCategories(catalog, controller.signal), fetchTables(catalog, controller.signal), fetchOrders(catalog, controller.signal)])
      .then(([items, groups, tableRows, storedOrders]) => {
        if (controller.signal.aborted) return
        setSavedOrders(storedOrders)
        setItemData(items)
        const activeTables = tableRows.filter(row => row.status === 'ACTIVE')
        setTables(activeTables)
        setTable(current => activeTables.some(row => String(row.id) === current) ? current : '')
        const activeGroups = groups.filter(group => group.status === 'ACTIVE').sort((a, b) => a.displayOrder - b.displayOrder)
        const groupIds = new Set(activeGroups.map(group => Number(group.id)))
        setCategories(activeGroups.map(group => ({ id: String(group.id), name: group.name, parentId: group.parentId === null ? null : String(group.parentId) })))
        setCategory(current => activeGroups.some(group => String(group.id) === current) ? current : '')
        setMenu(items.filter(item => item.status === 'ACTIVE' && (item.categoryId === null || groupIds.has(item.categoryId))).map(item => ({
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
  function chooseTable(id: string) {
    setTable(id)
    setAnnouncement('')
    setTableParams(current => {
      const next = new URLSearchParams(current)
      if (id) next.set('table', id)
      else next.delete('table')
      return next
    }, { replace: true })
  }
  const [category, setCategory] = useState('')

  const [search, setSearch] = useState('')
  const [orders, setOrders] = useState<Partial<Record<string, TableOrder>>>({})
  const [announcement, setAnnouncement] = useState('')
  const tableSavedOrders = savedOrders.map(saved => ({ ...saved, units: saved.units.filter(unit => String(unit.tableId) === table) })).filter(saved => saved.units.length > 0)
  const savedTotal = tableSavedOrders.reduce((sum, saved) => sum + saved.units.reduce((amount, unit) => amount + Math.round(unit.price * 100), 0), 0)
  const order = orders[table] ?? emptyOrder
  const orderDishes = [...new Map([...menu, ...Object.values(configured)].map(dish => [dish.id, dish])).values()]
  const draftDishes = orderDishes.filter((dish) => order.draft.quantities[dish.id])
  const count = draftDishes.reduce((sum, dish) => sum + (order.draft.quantities[dish.id] ?? 0), 0)
  const total = draftDishes.reduce((sum, dish) => sum + dish.price * (order.draft.quantities[dish.id] ?? 0), 0)
  const query = search.trim().toLowerCase()

  const dishes = menu.filter((dish) =>
    (category === '' || dish.category === category)
    && `${dish.name} ${dish.description}`.toLowerCase().includes(query),
  )

  const childCategories = category ? categories.filter(row => row.parentId === category && row.name.toLowerCase().includes(query)) : []
  const entries = [
    ...childCategories.map(value => ({ kind: 'category' as const, value })),
    ...dishes.map(value => ({ kind: 'item' as const, value })),
  ]

  useEffect(() => { setPage(0) }, [category, search, layout.columns, layout.rows])
  const pageCount = Math.max(1, Math.ceil(entries.length / ((layout.columns * layout.rows))))
  const currentPage = Math.min(page, pageCount - 1)

  function updateOrder(update: (current: TableOrder) => TableOrder) {
    setOrders((current) => ({ ...current, [table]: update(current[table] ?? emptyOrder) }))
  }

  function changeQuantity(id: DishId, delta: number) {
    if (orderLocked) return
    if (delta > 0) setOrderOpen(true)
    updateOrder((current) => {
      const quantities = { ...current.draft.quantities }
      const quantity = (quantities[id] ?? 0) + delta
      if (quantity > 0) quantities[id] = quantity
      else delete quantities[id]
      return { ...current, draft: { ...current.draft, quantities } }
    })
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
      setOrders(current => ({ ...current, [String(request!.tableId)]: { draft: { quantities: {}, note: '' } } }))
      rememberPending(null)
      setAnnouncement(t('pos.orderSaved', { count: saved.units.length }))
    } catch (failure) {
      if (failure instanceof ApiError && failure.status && failure.status >= 400 && failure.status < 500) rememberPending(null)
      setSendError(failure instanceof Error ? failure.message : t('pos.orderSaveFailed'))
    } finally { savingRef.current = false; setSavingOrder(false) }
  }

  if (!table) return (
    <div className="waiter-demo waiter-demo--tables">
      {transferTable && <TableTransferDialog catalog={catalog} source={transferTable.source} tables={tables} wholeTable={transferTable.wholeTable} onOrdersChange={setSavedOrders} onClose={() => setTransferTable(null)} />}
      <header className="waiter-demo__header">
        <div className="waiter-demo__identity">{back}<div><strong>{restaurantName || '—'}</strong><span>{t('pos.chooseTable', { defaultValue: 'Select a table' })}</span></div></div>
        <div className="waiter-demo__header-actions"><LanguageToggle /><ThemeToggle /></div>
      </header>
      <main className="waiter-tables">
        <div className="waiter-tables__toolbar"><div><h1>{t('pos.tables', { defaultValue: 'Tables' })}</h1><p>{t('pos.chooseTableHint', { defaultValue: 'Choose a table to start or continue an order.' })}</p></div>
          <input type="search" value={tableSearch} onChange={event => setTableSearch(event.target.value)} placeholder={t('pos.searchTables', { defaultValue: 'Search tables…' })} aria-label={t('pos.searchTables', { defaultValue: 'Search tables…' })} />
        </div>
        {loading ? <p role="status">{t('pos.loadingTables', { defaultValue: 'Loading tables…' })}</p>
          : error ? <p role="alert">{t('pos.tablesLoadFailed')} <button onClick={() => setReload(value => value + 1)}>{t('pos.retry')}</button></p>
          : <div className="waiter-tables__grid">
            {tables.filter(row => row.name.toLowerCase().includes(tableSearch.trim().toLowerCase())).map(row => {
              const ticket = orders[String(row.id)]
              const portions = Object.values(ticket?.draft.quantities ?? {}).reduce<number>((sum, n) => sum + (n ?? 0), 0)
              const state = portions ? 'draft' : savedOrders.some(saved => saved.units.some(unit => unit.tableId === row.id)) ? 'ordered' : 'open'
              return <div className="waiter-tables__tile" key={row.id}><button className="waiter-tables__card" data-state={state} onClick={() => chooseTable(String(row.id))}>
                <span className="waiter-tables__status"><i aria-hidden="true" />{t('pos.tableState.' + state, { defaultValue: state === 'draft' ? 'Draft' : state === 'ordered' ? 'Ordered' : 'Open' })}</span>
                <span className="waiter-tables__plan" data-shape={row.shape === 'ROUND' ? 'round' : 'square'}>
                  <svg className="waiter-tables__chairs" viewBox="0 0 136 136" aria-hidden="true">
                    {tableSeats(row.seats, row.shape ?? 'SQUARE').map((seat, index) => <rect key={index} x={-seat.width / 2} y="-3" width={seat.width} height="6" rx="2" transform={`translate(${seat.x} ${seat.y}) rotate(${seat.rotation})`} />)}
                  </svg>
                  <span className="waiter-tables__desk"><strong>{row.name}</strong></span>
                </span>
                <span className="waiter-tables__seats">{t('pos.tableSeatCount', { count: row.seats, defaultValue: '{{count}} seats' })} · {t(row.shape === 'ROUND' ? 'pos.roundTable' : 'pos.squareTable')}</span>
                {portions > 0 && <span className="waiter-tables__draft">{t('pos.tableDraftCount', { count: portions, defaultValue: '{{count}} items in draft' })}</span>}
              </button>
                <details className="waiter-tables__menu" onKeyDown={event => { if (event.key === 'Escape') event.currentTarget.removeAttribute('open') }}>
                  <summary aria-label={t('pos.tableActions', { name: row.name })}>⋯</summary>
                  <div>{[false, true].map(wholeTable => <button key={String(wholeTable)} type="button" disabled={orderLocked} onClick={event => {
                    event.currentTarget.closest('details')?.removeAttribute('open')
                    setTransferTable({ source: row, wholeTable })
                  }}>{t(wholeTable ? 'pos.transferWholeTable' : 'pos.transferPortions')}</button>)}</div>
                </details>
              </div>
            })}
          </div>}
        {!loading && !error && !tables.some(row => row.name.toLowerCase().includes(tableSearch.trim().toLowerCase())) && <p className="waiter-tables__empty">{t('pos.noTablesFound', { defaultValue: 'No tables found.' })}</p>}
      </main>
    </div>
  )

  return (
    <div className="waiter-demo">
      {customizing && <ItemCustomizationDialog showImages={layout.display === 'image'} key={customizing.id} item={customizing.source} items={itemData} catalog={catalog} initialSelection={customizing.selection} initialQuantity={editingLine ? order.draft.quantities[editingLine] ?? 1 : 1} editing={!!editingLine} onClose={() => { setCustomizing(null); setEditingLine(null) }} onAdd={(result, quantity) => {
        const id = customizing.source.classAssignments.length ? 'custom:' + result.key : String(customizing.source.id)
        setConfigured(current => ({ ...current, [id]: { ...customizing, id, price: result.price, customization: result.labels.join('\n'), selection: result.selection } }))
        updateOrder(current => ({ ...current, draft: { ...current.draft, quantities: replaceDraftLine(current.draft.quantities, editingLine, id, quantity) } }))
        setOrderOpen(true)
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

        <div className="waiter-demo__header-actions">

          <LanguageToggle />
          <ThemeToggle />
        </div>
      </header>

      <main className="waiter-demo__workspace" data-order-open={orderOpen} data-category-position={layout.categoryPosition} data-category-display={layout.categoryDisplay} data-total-side={layout.side} data-display={layout.display} data-descriptions={layout.descriptions} style={{ '--pos-font-size': layout.fontSize + 'px', '--pos-columns': layout.columns, '--pos-rows': layout.rows } as CSSProperties}>
        <section className="waiter-demo__menu" aria-label={t('pos.menu')}>
          <div className="waiter-demo__menu-head">
            {/* <div><h1 id="waiter-menu-heading">{t('pos.menu')}</h1><p>Taking an order for {tableName}</p></div> */}
            <input type="search" aria-label={t('pos.searchDishes')} placeholder={t('pos.searchDishesPlaceholder')} value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
          <CategoryBrowser categories={categories} selected={category} position={layout.categoryPosition} showImages={layout.categoryDisplay === 'image'} catalog={catalog} onSelect={setCategory} />
          <div className="waiter-demo__menu-scroll" data-empty={!loading && !error && entries.length === 0} role="region" aria-label={t('pos.dishes')}>
            <div className="waiter-demo__dishes">
              {entries.slice(currentPage * (layout.columns * layout.rows), (currentPage + 1) * (layout.columns * layout.rows)).map((entry) => {
                if (entry.kind === 'category') return (
                  <button className="waiter-demo__dish waiter-demo__subcategory" key={'category-' + entry.value.id} type="button" disabled={loading || error} onClick={() => setCategory(entry.value.id)}>
                    <span className="waiter-demo__subcategory-art">
                      <DishPhoto src={categoryImagePath(catalog, entry.value.id)} />
                    </span>
                    <span className="waiter-demo__subcategory-footer">
                      <strong>{entry.value.name}</strong>
                      <svg className="waiter-demo__subcategory-arrow" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>
                    </span>
                  </button>
                )
                const dish = entry.value
                return (
                <button className="waiter-demo__dish" key={'item-' + dish.id} type="button" disabled={!table || loading || error || orderLocked} onClick={() => { if (dish.source.classAssignments.length) { setEditingLine(null); setCustomizing(dish) } else changeQuantity(dish.id, 1) }} aria-label={t('pos.addDish', { name: dish.name, price: money(dish.price) })}>
                  <DishPhoto src={dish.photo} />
                  <span className="waiter-demo__dish-info">
                    <strong>{dish.name}</strong>
                    {layout.descriptions && <span className="waiter-demo__muted" title={dish.description}>{dish.description}</span>}
                    <span className="waiter-demo__dish-bottom">{money(dish.price)}<span aria-hidden="true">+</span></span>
                  </span>
                </button>
              )})}
            </div>
            {pageCount > 1 && <nav className="waiter-demo__pagination" aria-label={t('pos.itemPages')}><button disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>←</button><span>{currentPage + 1} / {pageCount}</span><button disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}>→</button></nav>}
            {loading && <p role="status">{t('pos.loadingMenu')}</p>}
            {error && <p role="alert">{t('pos.menuLoadFailed')} <button onClick={() => setReload(value => value + 1)}>{t('pos.retry')}</button></p>}
            {!loading && !error && entries.length === 0 && <p className="waiter-demo__muted waiter-demo__no-dishes" role="status">{t('pos.noMatchingDishes')}</p>}
          </div>
        </section>

        <aside id="waiter-order-panel" className="waiter-demo__order" aria-label={t('pos.order')}>
          <button type="button" className="waiter-demo__order-toggle" aria-label={orderOpen ? t('pos.hideOrder', { defaultValue: 'Hide order' }) : t('pos.showOrder', { defaultValue: 'Show order' })} title={orderOpen ? t('pos.hideOrder', { defaultValue: 'Hide order' }) : t('pos.showOrder', { defaultValue: 'Show order' })} aria-expanded={orderOpen} aria-controls="waiter-order-panel" onClick={() => setOrderOpen(open => !open)}>
            <span aria-hidden="true">{(layout.side === 'left') === orderOpen ? '‹' : '›'}</span>
          </button>
          <div className="waiter-demo__order-head">
            <div className="waiter-demo__table-heading"><div id="waiter-order-heading">
              <SidebarSelect id="waiter-table-select" className="waiter-demo__table-picker" label={t('pos.chooseTable')} hideLabel menuPortal scrollSelectedIntoView
                disabled={!tables.length || loading || error} value={table}
                onChange={chooseTable}
                options={tables.length ? tables.map(row => {
                  const number = String(row.id)
                  const tableOrder = orders[number]
                  const hasDraft = Boolean(tableOrder && Object.keys(tableOrder.draft.quantities).length > 0)
                  const status = t('pos.tableState.' + (hasDraft ? 'draft' : savedOrders.some(saved => saved.units.some(unit => unit.tableId === row.id)) ? 'ordered' : 'open'))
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
                    <li key={dish.id}>
                      <strong>{dish.name}{dish.customization && <small className="waiter-demo__modifiers">{dish.customization}</small>}</strong>
                      <span>{money(dish.price * quantity)}</span>
                      <div className="waiter-demo__stepper">
                        <button type="button" disabled={orderLocked} aria-label={t('pos.removeOneDish', { name: dish.name })} onClick={() => changeQuantity(dish.id, -1)}>−</button>
                        <span>{quantity}</span>
                        <button type="button" disabled={orderLocked} aria-label={t('pos.addOneDish', { name: dish.name })} onClick={() => changeQuantity(dish.id, 1)}>+</button>
                      </div>
                      <div className="waiter-demo__line-actions">
                        <button type="button" disabled={orderLocked} aria-label={t('pos.editOrderLine', { name: dish.name })} title={t('pos.editOrderLine', { name: dish.name })} onClick={() => { setEditingLine(dish.id); setCustomizing(dish) }}><IconPencil /></button>
                        <button type="button" disabled={orderLocked} aria-label={t('pos.deleteOrderLine', { name: dish.name })} title={t('pos.deleteOrderLine', { name: dish.name })} onClick={() => { updateOrder(current => { const quantities = { ...current.draft.quantities }; delete quantities[dish.id]; return { ...current, draft: { ...current.draft, quantities } } }); setAnnouncement('') }}><IconTrash /></button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}

            {tableSavedOrders.length > 0 && <section className="waiter-demo__sent" aria-label={t('pos.savedOrders')}>
              <h3>{t('pos.savedOrders')}</h3>
              {tableSavedOrders.map(saved => <details key={saved.id} open>
                <summary>#{saved.number} · {new Date(saved.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</summary>
                <ul className="waiter-demo__saved-units">{saved.units.map(unit => <li key={unit.id}>
                  <div><strong>{unit.name}</strong><small>#{unit.number} · {t('pos.unitUnpaid')}</small>
                    {unit.options.map(option => <small key={option.classId + ':' + option.optionId}>{option.className}: {option.name}</small>)}
                  </div>
                  <div><strong>{money(Math.round(unit.price * 100))}</strong></div>
                </li>)}</ul>
                {saved.note && <p>{saved.note}</p>}
              </details>)}
            </section>}

          </ScrollArea>
          <div className="waiter-demo__order-footer">
            <label className="waiter-demo__note">
              {t('pos.kitchenNote')}
              <textarea disabled={orderLocked} rows={2} maxLength={250} value={order.draft.note} placeholder={t('pos.kitchenNotePlaceholder')} onChange={(event) => {
                const note = event.target.value
                updateOrder((current) => ({ ...current, draft: { ...current.draft, note } }))
              }} />
            </label>
            <p className="waiter-demo__notice" role="status">{announcement}</p>
            {sendError && <p role="alert">{sendError}</p>}
            {pendingSubmission && <p role="status">{t('pos.orderRetryHint')}</p>}
            {savedTotal > 0 && <div><span>{t('pos.savedOrderTotal')}</span><strong>{money(savedTotal)}</strong></div>}
            <div><span>{t('pos.draftSubtotal')}</span><strong>{money(total)}</strong></div>
            <button type="button" disabled={savingOrder || (!pendingSubmission && count === 0) || !table || loading || error} onClick={sendOrder}>{t(savingOrder ? 'pos.savingOrder' : pendingSubmission ? 'pos.retrySaveOrder' : 'pos.saveAndSendOrder')} <span aria-hidden="true"></span></button>
          </div>
        </aside>
      </main>
    </div>
  )
}
