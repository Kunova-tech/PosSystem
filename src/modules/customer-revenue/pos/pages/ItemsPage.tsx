import { useMemo, useState, type ChangeEvent, type CSSProperties, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { TablePanel } from '@/components/ui/TablePanel'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { SidebarSelect } from '@/components/navigation/SidebarSelect'
import { TextField } from '@/components/ui/TextField'
import { IconPlus, IconSearch, IconPencil, IconTrash, IconX } from '@/components/icons/Icons'
import './ItemsPage.css'

type BlockedOrder = 'none' | 'dine-in' | 'takeaway'
type Item = {
  id: string
  name: string
  barcode: string
  longDescription: string
  shortDescription: string
  kitchenDescription: string
  price: number
  blockedOrder: BlockedOrder
  uom: string
  photo: string
  icon: string
  color: string
  available: boolean
}

const seedItems: Item[] = [
  { id: 'ITEM-1001', name: 'Flat White', barcode: '8881001001001', longDescription: 'Double espresso with velvety steamed milk, crafted with our house blend.', shortDescription: 'Double espresso with velvety milk.', kitchenDescription: 'Flat white · regular · dine-in ceramic cup', price: 5.5, blockedOrder: 'none', uom: 'cup', photo: '', icon: '☕', color: '#9c7658', available: true },
  { id: 'ITEM-1002', name: 'Cappuccino', barcode: '8881001001002', longDescription: 'Espresso with steamed milk and a deep layer of foam.', shortDescription: 'Espresso with soft milk foam.', kitchenDescription: 'Cappuccino · regular', price: 5.8, blockedOrder: 'none', uom: 'cup', photo: '', icon: '☕', color: '#bb916a', available: true },
  { id: 'ITEM-1003', name: 'Matcha Latte', barcode: '8881001001003', longDescription: 'Stone-ground matcha blended with your choice of milk.', shortDescription: 'Ceremonial matcha latte.', kitchenDescription: 'Matcha latte · select milk · hot/iced', price: 6.2, blockedOrder: 'takeaway', uom: 'cup', photo: '', icon: '🍵', color: '#73936f', available: true },
  { id: 'ITEM-1004', name: 'Yuzu Sparkler', barcode: '8881001001004', longDescription: 'Bright yuzu citrus with sparkling water and a fresh citrus garnish.', shortDescription: 'Yuzu citrus sparkling drink.', kitchenDescription: 'Yuzu sparkler · iced · no straw by default', price: 5.9, blockedOrder: 'dine-in', uom: 'glass', photo: '', icon: '🥤', color: '#4a9c9a', available: true },
  { id: 'ITEM-1005', name: 'Fresh Orange Juice', barcode: '8881001001005', longDescription: 'Freshly pressed orange juice.', shortDescription: 'Freshly pressed orange juice.', kitchenDescription: 'Orange juice · chilled', price: 6.5, blockedOrder: 'none', uom: 'bottle', photo: '', icon: '🍊', color: '#df9b46', available: false },
  { id: 'ITEM-1006', name: 'Butter Croissant', barcode: '8881001001006', longDescription: 'Flaky, golden croissant baked fresh each morning.', shortDescription: 'Freshly baked butter croissant.', kitchenDescription: 'Croissant · warm if requested', price: 4.2, blockedOrder: 'none', uom: 'piece', photo: '', icon: '🥐', color: '#d49a4a', available: true },
  { id: 'ITEM-1007', name: 'Avocado Toast', barcode: '8881001001007', longDescription: 'Sourdough toast topped with avocado, herbs and lemon.', shortDescription: 'Sourdough with avocado and herbs.', kitchenDescription: 'Avocado toast · cut in half · serve on ceramic plate', price: 12.5, blockedOrder: 'dine-in', uom: 'plate', photo: '', icon: '🥑', color: '#7a9a69', available: true },
  { id: 'ITEM-1008', name: 'Pumpkin Spice Latte', barcode: '8881001001008', longDescription: 'A seasonal espresso drink with pumpkin and warm spices.', shortDescription: 'Seasonal pumpkin spice latte.', kitchenDescription: 'Pumpkin spice latte · seasonal topping', price: 6.8, blockedOrder: 'none', uom: 'cup', photo: '', icon: '🎃', color: '#c66548', available: false },
]

export function ItemsPage() {
  const [items, setItems] = useState(seedItems)
  const [query, setQuery] = useState('')
  const [availabilityFilter, setAvailabilityFilter] = useState<'all' | 'available' | 'unavailable'>('all')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [itemId, setItemId] = useState('')
  const [name, setName] = useState('')
  const [barcode, setBarcode] = useState('')
  const [longDescription, setLongDescription] = useState('')
  const [shortDescription, setShortDescription] = useState('')
  const [kitchenDescription, setKitchenDescription] = useState('')
  const [price, setPrice] = useState('')
  const [blockedOrder, setBlockedOrder] = useState<BlockedOrder>('none')
  const [uom, setUom] = useState('piece')
  const [photo, setPhoto] = useState('')
  const [available, setAvailable] = useState(true)
  const [formError, setFormError] = useState('')

  const filteredItems = useMemo(() => items.filter(item => {
    const matchesText = `${item.id} ${item.name} ${item.barcode}`.toLowerCase().includes(query.trim().toLowerCase())
    const matchesAvailability = availabilityFilter === 'all' || item.available === (availabilityFilter === 'available')
    return matchesText && matchesAvailability
  }), [items, query, availabilityFilter])
  const activeCount = items.filter(item => item.available).length
  const restrictedCount = items.filter(item => item.blockedOrder !== 'none').length

  function openCreate() {
    setEditingId(null)
    setItemId(`ITEM-${String(Date.now()).slice(-6)}`)
    setName('')
    setBarcode('')
    setLongDescription('')
    setShortDescription('')
    setKitchenDescription('')
    setPrice('')
    setBlockedOrder('none')
    setUom('piece')
    setPhoto('')
    setAvailable(true)
    setFormError('')
    setDialogOpen(true)
  }

  function openEdit(item: Item) {
    setEditingId(item.id)
    setItemId(item.id)
    setName(item.name)
    setBarcode(item.barcode)
    setLongDescription(item.longDescription)
    setShortDescription(item.shortDescription)
    setKitchenDescription(item.kitchenDescription)
    setPrice(String(item.price))
    setBlockedOrder(item.blockedOrder)
    setUom(item.uom)
    setPhoto(item.photo)
    setAvailable(item.available)
    setFormError('')
    setDialogOpen(true)
  }

  function saveItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!itemId.trim() || !name.trim() || !price || Number(price) < 0 || Number.isNaN(Number(price))) {
      setFormError('Enter an item ID, name and a valid price.')
      return
    }
    const duplicateId = items.some(item => item.id.toLowerCase() === itemId.trim().toLowerCase() && item.id !== editingId)
    if (duplicateId) {
      setFormError('This item ID is already in use.')
      return
    }
    const details = { id: itemId.trim(), name: name.trim(), barcode: barcode.trim(), longDescription: longDescription.trim(), shortDescription: shortDescription.trim(), kitchenDescription: kitchenDescription.trim(), price: Number(price), blockedOrder, uom: uom.trim() || 'piece', photo, available }
    if (editingId) {
      setItems(current => current.map(item => item.id === editingId ? { ...item, ...details } : item))
    } else {
      setItems(current => [{ ...details, icon: '🍴', color: '#7c73ff' }, ...current])
    }
    setDialogOpen(false)
  }

  function handlePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => { if (typeof reader.result === 'string') setPhoto(reader.result) }
    reader.readAsDataURL(file)
  }

  return <main className="pos-items">
    {/* <header className="pos-items__header">
      <div><p className="pos-items__eyebrow">POS <span>/</span>Items</p><h1>Items</h1><p className="pos-items__subtitle">Manage products, pricing and availability across your POS menu.</p></div>
      <Button onClick={openCreate}><IconPlus /> Add item</Button>
    </header> */}

    <section className="pos-items__stats" aria-label="Item overview">
      <article><span className="pos-items__stat-icon pos-items__stat-icon--violet">▦</span><span><small>Total items</small><strong>{items.length}</strong></span><small>In your product catalog</small></article>
      <article><span className="pos-items__stat-icon pos-items__stat-icon--green">✓</span><span><small>Available</small><strong>{activeCount}</strong></span><small>Ready to sell</small></article>
      <article><span className="pos-items__stat-icon pos-items__stat-icon--amber">⌁</span><span><small>Order restrictions</small><strong>{restrictedCount}</strong></span><small>Dine-in or takeaway rules</small></article>
    </section>

    <TablePanel className="pos-items__panel">
      {/* <header className="pos-items__panel-header">
        <div>
          <h2>All items</h2>
          <p>Search and update your POS product catalog.</p>
        </div>
        <span>{filteredItems.length} items</span>
      </header> */}
      <TableToolbar
        search={<><IconSearch /><TextField type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search ID, name or barcode" aria-label="Search items" /></>}
        filters={<SidebarSelect id="pos-item-availability" label="Availability" value={availabilityFilter} onChange={value => setAvailabilityFilter(value as typeof availabilityFilter)} options={[{ value: 'all', label: 'All items' }, { value: 'available', label: 'Available' }, { value: 'unavailable', label: 'Not available' }]} />}
        actions={<Button onClick={openCreate}><IconPlus /> Add item</Button>}
      />
      <div className="pos-items__table-wrap"><table className="pos-items__table">
        <thead><tr><th>Item</th><th>ID / Barcode</th><th>UOM</th><th>Price</th><th>Order rule</th><th>Availability</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{filteredItems.map(item => <tr key={item.id}>
          <td><div className="pos-items__item">{item.photo ? <img className="pos-items__photo" src={item.photo} alt="" /> : <span className="pos-items__photo" style={{ '--item-color': item.color } as CSSProperties}>{item.icon}</span>}<span><strong>{item.name}</strong><small>{item.shortDescription || item.longDescription || 'No description'}</small></span></div></td>
          <td><span className="pos-items__identifier"><strong>{item.id}</strong><small>{item.barcode || 'No barcode'}</small></span></td>
          <td><span className="pos-items__category">{item.uom}</span></td>
          <td className="pos-items__price">${item.price.toFixed(2)}</td>
          <td><span className="pos-items__order-rule">{item.blockedOrder === 'none' ? 'No restriction' : item.blockedOrder === 'dine-in' ? 'Dine-in only' : 'Takeaway only'}</span></td>
          <td><button type="button" className={`pos-items__status${item.available ? ' is-available' : ' is-unavailable'}`} onClick={() => setItems(current => current.map(row => row.id === item.id ? { ...row, available: !row.available } : row))} aria-label={`Mark ${item.name} ${item.available ? 'not available' : 'available'}`}>{item.available ? 'Available' : 'Not available'}</button></td>
          <td><div className="pos-items__actions"><button type="button" aria-label={`Edit ${item.name}`} onClick={() => openEdit(item)}><IconPencil /></button><button type="button" aria-label={`Delete ${item.name}`} onClick={() => setItems(current => current.filter(row => row.id !== item.id))}><IconTrash /></button></div></td>
        </tr>)}</tbody>
      </table>{filteredItems.length === 0 ? <div className="pos-items__empty"><strong>No items found</strong><p>Try changing the search or filters.</p></div> : null}</div>
      <footer className="pos-items__footer"><span>Showing <strong>{filteredItems.length}</strong> of <strong>{items.length}</strong> items</span><span>Preview catalog</span></footer>
    </TablePanel>

    {dialogOpen ? <div className="pos-items__scrim" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setDialogOpen(false) }}>
      <section className="pos-items__dialog" role="dialog" aria-modal="true" aria-labelledby="item-dialog-title">
        <header><div><span className="pos-items__dialog-icon">{editingId ? '✎' : '+'}</span><span><h2 id="item-dialog-title">{editingId ? 'Edit item' : 'Add item'}</h2><p>Set the item details shown to staff at checkout.</p></span></div><button type="button" aria-label="Close dialog" onClick={() => setDialogOpen(false)}><IconX /></button></header>
        <form className="pos-items__form-grid" onSubmit={saveItem}>
          <label className="pos-items__field--id"><span>Item ID <b>*</b></span><TextField autoFocus value={itemId} onChange={event => { setItemId(event.target.value); setFormError('') }} placeholder="e.g. ITEM-1009" /></label>
          <label className="pos-items__field--name"><span>Item name <b>*</b></span><TextField value={name} onChange={event => { setName(event.target.value); setFormError('') }} placeholder="e.g. Vanilla Latte" /></label>
          <div className="pos-items__photo-field"><span>Photo</span><div className="pos-items__photo-control">{photo ? <img src={photo} alt="Item preview" /> : <span className="pos-items__photo-placeholder" style={{ '--item-color': items.find(item => item.id === editingId)?.color ?? '#7c73ff' } as CSSProperties}>{items.find(item => item.id === editingId)?.icon ?? '🍴'}</span>}<label className="pos-items__upload-button">{photo ? 'Change photo' : 'Upload photo'}<input type="file" accept="image/*" onChange={handlePhoto} /></label>{photo ? <button type="button" className="pos-items__remove-photo" onClick={() => setPhoto('')}>Remove</button> : null}</div></div>
          <label className="pos-items__field--barcode"><span>Barcode</span><TextField value={barcode} onChange={event => setBarcode(event.target.value)} placeholder="Scan or enter barcode" /></label>
          <label className="pos-items__field--uom"><span>UOM</span><TextField value={uom} onChange={event => setUom(event.target.value)} placeholder="e.g. cup, piece, portion" /></label>
          <label className="pos-items__field--long-description"><span>Long description</span><textarea rows={3} maxLength={1000} value={longDescription} onChange={event => setLongDescription(event.target.value)} placeholder="Full item description" /></label>
          <label className="pos-items__field--short-description"><span>Short description</span><textarea rows={2} maxLength={180} value={shortDescription} onChange={event => setShortDescription(event.target.value)} placeholder="Short description for menus" /></label>
          <label className="pos-items__field--kitchen-description"><span>Kitchen description</span><textarea rows={2} maxLength={300} value={kitchenDescription} onChange={event => setKitchenDescription(event.target.value)} placeholder="Preparation notes for kitchen staff" /></label>
          <label className="pos-items__field--price"><span>Price <b>*</b></span><TextField type="number" min="0" step="0.01" value={price} onChange={event => { setPrice(event.target.value); setFormError('') }} placeholder="0.00" /></label>
          <label className="pos-items__field--blocked-order"><span>Blocked order</span><select value={blockedOrder} onChange={event => setBlockedOrder(event.target.value as BlockedOrder)}><option value="none">No restriction</option><option value="dine-in">Dine-in only</option><option value="takeaway">Takeaway only</option></select></label>
          <label className="pos-items__availability"><span>Availability</span><span><input type="checkbox" role="switch" checked={available} onChange={event => setAvailable(event.target.checked)} /><strong>{available ? 'Available for sale' : 'Not available'}</strong></span></label>
          {formError ? <p className="pos-items__error" role="alert">{formError}</p> : null}
          <div className="pos-items__dialog-actions"><Button variant="secondary" onClick={() => setDialogOpen(false)}>Cancel</Button><Button type="submit">Save item</Button></div>
        </form>
      </section>
    </div> : null}
  </main>
}
