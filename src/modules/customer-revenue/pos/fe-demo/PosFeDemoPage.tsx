import { useState, type ReactNode } from 'react'
import './PosFeDemoPage.css'

const categories = ['All dishes', 'Broths', 'Meat', 'Seafood', 'Vegetables'] as const

const menu = [
  { id: 'tomato', name: 'Tomato Broth', category: 'Broths', price: 1800, description: 'Mellow and sweet', photo: '0% 0%' },
  { id: 'mala', name: 'Sichuan Mala Broth', category: 'Broths', price: 2200, description: 'Chilli & peppercorn', photo: '50% 0%' },
  { id: 'mushroom', name: 'Mushroom Broth', category: 'Broths', price: 1800, description: 'Light and savoury', photo: '100% 0%' },
  { id: 'beef', name: 'Marbled Beef Rolls', category: 'Meat', price: 2800, description: 'Thinly sliced beef', photo: '0% 100%' },
  { id: 'prawn', name: 'Handmade Prawn Paste', category: 'Seafood', price: 2400, description: 'Fresh prawn paste', photo: '50% 100%' },
  { id: 'greens', name: 'Market Vegetable Platter', category: 'Vegetables', price: 1400, description: 'Greens & mushrooms', photo: '100% 100%' },
] as const

const tables = ['01', '02', '03', '04', '05', '06']
type Dish = (typeof menu)[number]
type DishId = Dish['id']
type Quantities = Partial<Record<DishId, number>>
type Ticket = { quantities: Quantities; note: string }
type TableOrder = { draft: Ticket; sent: Ticket[] }

const emptyOrder: TableOrder = { draft: { quantities: {}, note: '' }, sent: [] }
const money = (cents: number) => `RM ${(cents / 100).toFixed(2)}`

export function PosFeDemoPage({ back }: { back?: ReactNode }) {
  const [table, setTable] = useState(tables[0])
  const [category, setCategory] = useState<(typeof categories)[number]>('All dishes')
  const [search, setSearch] = useState('')
  const [orders, setOrders] = useState<Partial<Record<string, TableOrder>>>({})
  const [announcement, setAnnouncement] = useState('')
  const order = orders[table] ?? emptyOrder
  const draftDishes = menu.filter((dish) => order.draft.quantities[dish.id])
  const count = draftDishes.reduce((sum, dish) => sum + (order.draft.quantities[dish.id] ?? 0), 0)
  const total = draftDishes.reduce((sum, dish) => sum + dish.price * (order.draft.quantities[dish.id] ?? 0), 0)
  const query = search.trim().toLowerCase()
  const dishes = menu.filter((dish) =>
    (category === 'All dishes' || dish.category === category)
    && `${dish.name} ${dish.description}`.toLowerCase().includes(query),
  )

  function updateOrder(update: (current: TableOrder) => TableOrder) {
    setOrders((current) => ({ ...current, [table]: update(current[table] ?? emptyOrder) }))
  }

  function changeQuantity(id: DishId, delta: number) {
    updateOrder((current) => {
      const quantities = { ...current.draft.quantities }
      const quantity = (quantities[id] ?? 0) + delta
      if (quantity > 0) quantities[id] = quantity
      else delete quantities[id]
      return { ...current, draft: { ...current.draft, quantities } }
    })
    setAnnouncement('')
  }

  function sendOrder() {
    if (count === 0) return
    updateOrder((current) => {
      if (Object.keys(current.draft.quantities).length === 0) return current
      return {
        draft: emptyOrder.draft,
        sent: [...current.sent, { ...current.draft, note: current.draft.note.trim() }],
      }
    })
    setAnnouncement(`Table ${table} · ${count} ${count === 1 ? 'portion' : 'portions'} sent to demo kitchen.`)
  }

  return (
    <div className="waiter-demo">
      <header className="waiter-demo__header">
        <div className="waiter-demo__identity">
          {back}
          <span className="waiter-demo__logo" aria-hidden="true">♨</span>
          <div><strong>Ember Hotpot</strong><span>Waiter ordering</span></div>
        </div>
        <select className="waiter-demo__table-select" aria-label="Select table" value={table} onChange={(event) => {
          setTable(event.target.value)
          setAnnouncement('')
        }}>
          {tables.map((number) => {
            const tableOrder = orders[number]
            const hasDraft = Boolean(tableOrder && Object.keys(tableOrder.draft.quantities).length > 0)
            const status = hasDraft ? 'Draft' : tableOrder?.sent.length ? 'Ordered' : 'Open'
            return <option key={number} value={number}>Table {number} · {status}</option>
          })}
        </select>
      </header>

      <main className="waiter-demo__workspace">
        <section className="waiter-demo__menu" aria-labelledby="waiter-menu-heading">
          <div className="waiter-demo__menu-head">
            <div><h1 id="waiter-menu-heading">Menu</h1><p>Taking an order for Table {table}</p></div>
            <input type="search" aria-label="Search dishes" placeholder="Search dishes…" value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
          <div className="waiter-demo__filters" role="group" aria-label="Menu category">
            {categories.map((label) => (
              <button key={label} type="button" aria-pressed={category === label} onClick={() => setCategory(label)}>{label}</button>
            ))}
          </div>
          <div className="waiter-demo__menu-scroll" role="region" aria-label="Dishes" tabIndex={0}>
            <div className="waiter-demo__dishes">
              {dishes.map((dish) => (
                <button className="waiter-demo__dish" key={dish.id} type="button" onClick={() => changeQuantity(dish.id, 1)} aria-label={`Add ${dish.name}, ${money(dish.price)}`}>
                  <span className="waiter-demo__photo" style={{ backgroundPosition: dish.photo }} aria-hidden="true" />
                  <span className="waiter-demo__dish-info">
                    <strong>{dish.name}</strong>
                    <span className="waiter-demo__muted">{dish.description}</span>
                    <span className="waiter-demo__dish-bottom">{money(dish.price)}<span aria-hidden="true">+</span></span>
                  </span>
                </button>
              ))}
            </div>
            {dishes.length === 0 && <p className="waiter-demo__muted">No matching dishes.</p>}
          </div>
        </section>

        <aside className="waiter-demo__order" aria-labelledby="waiter-order-heading">
          <div className="waiter-demo__order-head">
            <div><h2 id="waiter-order-heading">Table {table}</h2><p>Current order</p></div>
            <span className="waiter-demo__count">{count} {count === 1 ? 'portion' : 'portions'}</span>
          </div>
          <div className="waiter-demo__order-content" role="region" aria-label="Order details" tabIndex={0}>
            {draftDishes.length === 0 ? (
              <div className="waiter-demo__empty"><strong>No dishes queued</strong><span>Tap a dish to add it to this table.</span></div>
            ) : (
              <ul className="waiter-demo__lines">
                {draftDishes.map((dish) => {
                  const quantity = order.draft.quantities[dish.id] ?? 0
                  return (
                    <li key={dish.id}>
                      <strong>{dish.name}</strong>
                      <span>{money(dish.price * quantity)}</span>
                      <div className="waiter-demo__stepper">
                        <button type="button" aria-label={`Remove one ${dish.name}`} onClick={() => changeQuantity(dish.id, -1)}>−</button>
                        <span>{quantity}</span>
                        <button type="button" aria-label={`Add one ${dish.name}`} onClick={() => changeQuantity(dish.id, 1)}>+</button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
            <label className="waiter-demo__note">
              Kitchen note
              <textarea rows={2} maxLength={250} value={order.draft.note} placeholder="e.g. Serve the broth first" onChange={(event) => {
                const note = event.target.value
                updateOrder((current) => ({ ...current, draft: { ...current.draft, note } }))
              }} />
            </label>
            {order.sent.length > 0 && (
              <section className="waiter-demo__sent" aria-label="Sent orders">
                <h3>Sent to kitchen</h3>
                {order.sent.map((ticket, index) => (
                  <details key={index} open={index === order.sent.length - 1 ? true : undefined}>
                    <summary>Round {index + 1}</summary>
                    <ul>{menu.filter((dish) => ticket.quantities[dish.id]).map((dish) => (
                      <li key={dish.id}>{ticket.quantities[dish.id]} × {dish.name}</li>
                    ))}</ul>
                    {ticket.note && <p>{ticket.note}</p>}
                  </details>
                ))}
              </section>
            )}
          </div>
          <div className="waiter-demo__order-footer">
            <p className="waiter-demo__notice" role="status">{announcement}</p>
            <div><span>Draft subtotal</span><strong>{money(total)}</strong></div>
            <button type="button" disabled={count === 0} onClick={sendOrder}>Send to kitchen <span aria-hidden="true">→</span></button>
          </div>
        </aside>
      </main>
    </div>
  )
}
