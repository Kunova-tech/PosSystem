import { useMemo, useState, type CSSProperties, type DragEvent as ReactDragEvent, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/TextField'
import { TablePanel } from '@/components/ui/TablePanel'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { SidebarSelect } from '@/components/navigation/SidebarSelect'
import { IconPlus, IconSearch, IconPencil, IconTrash, IconX, IconEye } from '@/components/icons/Icons'
import './CategoriesPage.css'

type Category = {
  id: string
  name: string
  code: string
  itemPrefix: string
  description: string
  parentId: string | null
  color: string
  icon: string
  products: number
  status: 'active' | 'inactive'
  updated: string
}

const seedCategories: Category[] = [
  { id: 'cat-1', name: 'Beverages', code: 'BEV-001', description: 'Hot and cold drinks', parentId: null, color: '#8b6a50', icon: '☕', products: 0, status: 'active', updated: 'Today, 10:42 AM' },
  { id: 'cat-2', name: 'Coffee & Tea', code: 'BEV-002', description: 'Coffee, tea and signature drinks', parentId: 'cat-1', color: '#9a765b', icon: '🫖', products: 0, status: 'active', updated: 'Today, 10:42 AM' },
  { id: 'cat-3', name: 'Espresso', code: 'BEV-003', description: 'Espresso-based drinks', parentId: 'cat-2', color: '#8b6a50', icon: '☕', products: 32, status: 'active', updated: 'Today, 10:42 AM' },
  { id: 'cat-4', name: 'Tea & Matcha', code: 'BEV-004', description: 'Loose leaf tea and matcha', parentId: 'cat-2', color: '#73936f', icon: '🍵', products: 12, status: 'active', updated: 'Today, 9:18 AM' },
  { id: 'cat-5', name: 'Cold Drinks', code: 'BEV-005', description: 'Iced drinks, juices and refreshments', parentId: 'cat-1', color: '#4a9c9a', icon: '🥤', products: 24, status: 'active', updated: 'Yesterday' },
  { id: 'cat-6', name: 'Food', code: 'FOOD-001', description: 'Fresh food and meals', parentId: null, color: '#d47a5d', icon: '🍽️', products: 0, status: 'active', updated: 'Yesterday' },
  { id: 'cat-7', name: 'Bakery', code: 'FOOD-002', description: 'Freshly baked bread and pastries', parentId: 'cat-6', color: '#d49a4a', icon: '🥐', products: 18, status: 'active', updated: 'Today, 9:18 AM' },
  { id: 'cat-8', name: 'Meals', code: 'FOOD-003', description: 'Breakfast, lunch and all-day meals', parentId: 'cat-6', color: '#d47a5d', icon: '🥗', products: 41, status: 'active', updated: 'Yesterday' },
  { id: 'cat-9', name: 'Retail', code: 'RETL-001', description: 'Retail products and merchandise', parentId: null, color: '#8472c4', icon: '🛍️', products: 0, status: 'active', updated: 'Oct 28, 2026' },
  { id: 'cat-10', name: 'Merchandise', code: 'RETL-002', description: 'Branded goods and reusable items', parentId: 'cat-9', color: '#8472c4', icon: '🎁', products: 12, status: 'active', updated: 'Oct 28, 2026' },
  { id: 'cat-11', name: 'Seasonal Specials', code: 'SEAS-001', description: 'Limited-time menu items', parentId: null, color: '#c66583', icon: '✨', products: 7, status: 'inactive', updated: 'Oct 20, 2026' },
].map(category => ({ ...category, status: category.status as Category['status'], itemPrefix: category.code.split('-')[0] }))

type DropPlacement = 'before' | 'inside' | 'after'
type CategoryRow = { category: Category; depth: number; hasChildren: boolean }
type ProductPreview = { name: string; sku: string; price: number; status: 'Available' | 'Sold out' }

const sampleProducts: Record<string, ProductPreview[]> = {
  'cat-3': [
    { name: 'Flat White', sku: 'ESP-001', price: 5.5, status: 'Available' },
    { name: 'Cappuccino', sku: 'ESP-002', price: 5.8, status: 'Available' },
    { name: 'Americano', sku: 'ESP-003', price: 4.8, status: 'Available' },
  ],
  'cat-4': [
    { name: 'Matcha Latte', sku: 'TEA-001', price: 6.2, status: 'Available' },
    { name: 'Earl Grey', sku: 'TEA-002', price: 4.5, status: 'Available' },
  ],
  'cat-5': [
    { name: 'Yuzu Sparkler', sku: 'CLD-001', price: 5.9, status: 'Available' },
    { name: 'Fresh Orange Juice', sku: 'CLD-002', price: 6.5, status: 'Sold out' },
  ],
  'cat-7': [
    { name: 'Butter Croissant', sku: 'BAK-001', price: 4.2, status: 'Available' },
    { name: 'Almond Danish', sku: 'BAK-002', price: 4.8, status: 'Available' },
  ],
  'cat-8': [
    { name: 'Avocado Toast', sku: 'MEA-001', price: 12.5, status: 'Available' },
    { name: 'Mushroom Pasta', sku: 'MEA-002', price: 16, status: 'Available' },
  ],
  'cat-10': [
    { name: 'Reusable Cup', sku: 'MER-001', price: 18, status: 'Available' },
    { name: 'House Blend Beans', sku: 'MER-002', price: 22, status: 'Available' },
  ],
  'cat-11': [
    { name: 'Pumpkin Spice Latte', sku: 'SEA-001', price: 6.8, status: 'Available' },
  ],
}

function getDepth(categoryId: string | null, categories: Category[]): number {
  let depth = 0
  let current = categories.find(category => category.id === categoryId)
  while (current?.parentId) {
    depth += 1
    current = categories.find(category => category.id === current?.parentId)
  }
  return depth
}

function getDescendantIds(categoryId: string, categories: Category[]): Set<string> {
  const result = new Set<string>()
  const visit = (id: string) => categories.filter(category => category.parentId === id).forEach(child => {
    result.add(child.id)
    visit(child.id)
  })
  visit(categoryId)
  return result
}

function buildVisibleRows(categories: Category[], query: string, status: 'all' | Category['status'], expandedIds: Set<string>): CategoryRow[] {
  const normalized = query.trim().toLowerCase()
  const rows: CategoryRow[] = []
  const visit = (parentId: string | null, depth: number): boolean => {
    const siblings = categories.filter(category => category.parentId === parentId)
    let anyVisible = false
    siblings.forEach(category => {
      const children = categories.filter(child => child.parentId === category.id)
      const matchesText = `${category.name} ${category.code} ${category.description} ${category.itemPrefix}`.toLowerCase().includes(normalized)
      const matchesStatus = status === 'all' || category.status === status
      const ownMatch = matchesText && matchesStatus
      const childStart = rows.length
      const childHasMatch = visit(category.id, depth + 1)
      const childRows = rows.splice(childStart)
      if (!ownMatch && !childHasMatch) return
      anyVisible = true
      rows.push({ category, depth, hasChildren: children.length > 0 })
      if (normalized || expandedIds.has(category.id)) rows.push(...childRows)
    })
    return anyVisible
  }
  visit(null, 0)
  return rows
}

export function CategoriesPage() {
  const [categories, setCategories] = useState(seedCategories)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'all' | Category['status']>('all')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [itemPrefix, setItemPrefix] = useState('')
  const [description, setDescription] = useState('')
  const [formError, setFormError] = useState('')
  const [parentId, setParentId] = useState('')
  const [expandedIds, setExpandedIds] = useState(() => new Set(['cat-1', 'cat-2', 'cat-6', 'cat-9']))
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{ id: string; placement: DropPlacement } | null>(null)
  const [dragMessage, setDragMessage] = useState('')
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>('cat-3')

  const visibleRows = useMemo(() => buildVisibleRows(categories, query, status, expandedIds), [categories, query, status, expandedIds])
  const filteredCount = useMemo(() => buildVisibleRows(categories, query, status, new Set(categories.map(category => category.id))).length, [categories, query, status])
  const activeCount = categories.filter(category => category.status === 'active').length
  const productCount = categories.reduce((total, category) => total + category.products, 0)
  const selectedCategory = categories.find(category => category.id === selectedCategoryId) ?? null
  const selectedProductCategories = selectedCategory
    ? [selectedCategory, ...[...getDescendantIds(selectedCategory.id, categories)].map(id => categories.find(category => category.id === id)!).filter(Boolean)]
    : []
  const selectedProducts = selectedProductCategories.flatMap(category => (sampleProducts[category.id] ?? []).map(product => ({ ...product, categoryName: category.name, categoryIcon: category.icon, categoryColor: category.color })))
  const selectedProductCount = selectedProductCategories.reduce((total, category) => total + category.products, 0)
  // The inline product pane is currently hidden while the standalone Items page is being added.
  void selectedProducts
  void selectedProductCount

  function productCountFor(categoryId: string) {
    return [categoryId, ...getDescendantIds(categoryId, categories)].reduce((total, id) => total + (categories.find(category => category.id === id)?.products ?? 0), 0)
  }

  function openCreate() {
    setEditingId(null)
    setName('')
    setCode('')
    setItemPrefix('')
    setDescription('')
    setParentId('')
    setFormError('')
    setDialogOpen(true)
  }

  function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmedName = name.trim()
    if (!trimmedName) {
      setFormError('Enter a category name to continue.')
      return
    }
    const selectedParentId = parentId || null
    const editedDescendants = editingId ? getDescendantIds(editingId, categories) : new Set<string>()
    if (selectedParentId && (selectedParentId === editingId || editedDescendants.has(selectedParentId))) {
      setFormError('A category cannot be placed inside itself or one of its descendants.')
      return
    }
    if (editingId) {
      setCategories(current => current.map(category => category.id === editingId ? {
        ...category,
        name: trimmedName,
        code: code.trim() || category.code,
        itemPrefix: itemPrefix.trim(),
        description: description.trim() || 'No description added',
        parentId: selectedParentId,
        updated: 'Just now',
      } : category))
    } else {
      setCategories(current => [{
        id: `cat-${Date.now()}`,
        name: trimmedName,
        code: code.trim() || `CAT-${String(current.length + 1).padStart(3, '0')}`,
        itemPrefix: itemPrefix.trim(),
        description: description.trim() || 'No description added',
        parentId: selectedParentId,
        color: '#7c73ff',
        icon: '🏷️',
        products: 0,
        status: 'active',
        updated: 'Just now',
      }, ...current])
    }
    setDialogOpen(false)
  }

  function moveCategory(dragId: string, targetId: string, placement: DropPlacement) {
    if (dragId === targetId) return
    const source = categories.find(category => category.id === dragId)
    const target = categories.find(category => category.id === targetId)
    if (!source || !target) return
    const descendants = getDescendantIds(dragId, categories)
    if (descendants.has(targetId)) {
      setDragMessage('A category cannot be dropped into its own branch.')
      return
    }
    const nextParentId = placement === 'inside' ? targetId : target.parentId
    const next = categories.filter(category => category.id !== dragId)
    const moved = { ...source, parentId: nextParentId, updated: 'Just now' }
    const targetIndex = next.findIndex(category => category.id === targetId)
    const insertionIndex = placement === 'inside' ? next.length : targetIndex + (placement === 'after' ? 1 : 0)
    next.splice(insertionIndex < 0 ? next.length : insertionIndex, 0, moved)
    setCategories(next)
    setDragMessage('')
  }

  function handleDropOnCategory(event: ReactDragEvent<HTMLTableRowElement>, targetId: string) {
    event.preventDefault()
    const dragId = event.dataTransfer.getData('text/plain') || draggedId
    if (dragId && dropTarget?.id === targetId) moveCategory(dragId, targetId, dropTarget.placement)
    setDraggedId(null)
    setDropTarget(null)
  }

  function toggleStatus(id: string) {
    setCategories(current => current.map(category => category.id === id
      ? { ...category, status: category.status === 'active' ? 'inactive' : 'active' }
      : category))
  }

  function removeCategory(id: string) {
    const removed = categories.find(category => category.id === id)
    if (!removed) return
    const next = categories.filter(category => category.id !== id).map(category => category.parentId === id
      ? { ...category, parentId: removed.parentId }
      : category)
    setCategories(next)
    if (selectedCategoryId === id) setSelectedCategoryId(next[0]?.id ?? null)
  }

  return <main className="pos-categories">
    {/* <header className="pos-categories__header">
      <div>
        <p className="pos-categories__eyebrow">POS <span>/</span>Categories</p>
        <h1>Categories</h1>
        <p className="pos-categories__subtitle">Organize your menu and keep products easy to find at the point of sale.</p>
      </div>
    </header> */}

    <section className="pos-categories__stats" aria-label="Category overview">
      <article className="pos-categories__stat"><span className="pos-categories__stat-icon pos-categories__stat-icon--violet">▦</span><div><span>Total categories</span><strong>{categories.length}</strong></div><small>Across your POS menu</small></article>
      <article className="pos-categories__stat"><span className="pos-categories__stat-icon pos-categories__stat-icon--green">✓</span><div><span>Active categories</span><strong>{activeCount}</strong></div><small>Visible on the terminal</small></article>
      <article className="pos-categories__stat"><span className="pos-categories__stat-icon pos-categories__stat-icon--amber">◈</span><div><span>Products assigned</span><strong>{productCount}</strong></div><small>Across all categories</small></article>
    </section>

    <div className="pos-categories__management-grid">
    <TablePanel className="pos-categories__panel pos-categories__category-panel">
      {/* <div className="pos-categories__panel-heading">
        <div><h2>All categories</h2><p>Manage the groups shown on your POS terminal.</p></div>
        <span className="pos-categories__count">{filteredCount} shown</span>
      </div> */}
      <TableToolbar
        search={<><IconSearch /><TextField type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search categories" aria-label="Search categories" /></>}
        filters={<SidebarSelect id="pos-category-status" label="Status" value={status} onChange={value => setStatus(value as typeof status)} options={[{ value: 'all', label: 'All statuses' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />}
        actions={<Button onClick={openCreate}><IconPlus /> Add category</Button>}
      />
      <div className="pos-categories__drag-hint">
        Drag categories up or down to choose which appears first. Drop above or below a category to set its position, or in the center to make it a subcategory.
      </div>
      {dragMessage ? <p className="pos-categories__drag-error" role="status">{dragMessage}</p> : null}
      <div className="pos-categories__table-wrap">
        <table className="pos-categories__table">
          <thead><tr><th scope="col">Category</th><th scope="col">Category code</th><th scope="col">Category description</th><th scope="col">Item prefix</th><th scope="col">Products</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{visibleRows.map(({ category, depth, hasChildren }) => <tr
            key={category.id}
            draggable
            aria-selected={selectedCategoryId === category.id}
            onClick={() => setSelectedCategoryId(category.id)}
            className={[
              selectedCategoryId === category.id ? 'pos-categories__row--selected' : '',
              draggedId === category.id ? 'pos-categories__row--dragging' : '',
              dropTarget?.id === category.id ? `pos-categories__row--drop-${dropTarget.placement}` : '',
            ].filter(Boolean).join(' ')}
            onDragStart={event => { setDraggedId(category.id); setDragMessage(''); event.dataTransfer.setData('text/plain', category.id); event.dataTransfer.effectAllowed = 'move' }}
            onDragEnd={() => { setDraggedId(null); setDropTarget(null) }}
            onDragOver={event => {
              event.preventDefault()
              const bounds = event.currentTarget.getBoundingClientRect()
              const position = (event.clientY - bounds.top) / bounds.height
              const placement: DropPlacement = position < .25 ? 'before' : position > .75 ? 'after' : 'inside'
              setDropTarget({ id: category.id, placement })
            }}
            onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropTarget(current => current?.id === category.id ? null : current) }}
            onDrop={event => handleDropOnCategory(event, category.id)}
          >
            <td><div className="pos-categories__category" style={{ '--category-depth': depth } as CSSProperties}>
              <span className="pos-categories__drag-handle" title="Drag to move" aria-hidden="true">⠿</span>
              {hasChildren ? <button type="button" className={`pos-categories__tree-toggle${expandedIds.has(category.id) || query ? ' is-expanded' : ''}`} aria-label={`${expandedIds.has(category.id) ? 'Collapse' : 'Expand'} ${category.name}`} onClick={() => setExpandedIds(current => { const next = new Set(current); if (next.has(category.id)) next.delete(category.id); else next.add(category.id); return next })}>›</button> : <span className="pos-categories__tree-spacer" />}
              <span className="pos-categories__category-icon" style={{ '--category-color': category.color } as CSSProperties}>{category.icon}</span><span><strong>{category.name}</strong><small><em className="pos-categories__level">{depth === 0 ? 'Parent' : depth === 1 ? 'Child' : `Level ${depth + 1}`}</em></small></span>
            </div></td>
            <td><span className="pos-categories__code">{category.code}</span></td>
            <td className="pos-categories__description">{category.description}</td>
            <td>{category.itemPrefix ? <span className="pos-categories__code">{category.itemPrefix}</span> : '—'}</td>
            <td><span className="pos-categories__products">{productCountFor(category.id)}<small> items</small></span></td>
            <td><button type="button" className={`pos-categories__status pos-categories__status--${category.status}`} onClick={() => toggleStatus(category.id)} aria-label={`Set ${category.name} ${category.status === 'active' ? 'inactive' : 'active'}`}>{category.status === 'active' ? 'Active' : 'Inactive'}</button></td>
            <td><div className="pos-categories__actions"><button type="button" className="pos-categories__view-products" onClick={event => { event.stopPropagation(); setSelectedCategoryId(category.id) }} aria-label={`View products in ${category.name}`}><IconEye /><span>View</span></button><button type="button" aria-label={`Edit ${category.name}`} onClick={event => { event.stopPropagation(); setEditingId(category.id); setName(category.name); setCode(category.code); setItemPrefix(category.itemPrefix); setDescription(category.description); setParentId(category.parentId ?? ''); setFormError(''); setDialogOpen(true) }}><IconPencil /></button><button type="button" aria-label={`Delete ${category.name}`} onClick={event => { event.stopPropagation(); removeCategory(category.id) }}><IconTrash /></button></div></td>
          </tr>)}</tbody>
        </table>
        {visibleRows.length === 0 ? <div className="pos-categories__empty"><span>⌕</span><strong>No categories found</strong><p>Try another search or change the status filter.</p></div> : null}
      </div>
      <footer className="pos-categories__panel-footer"><span>Showing <strong>{filteredCount}</strong> of <strong>{categories.length}</strong> categories</span><span>Changes are saved locally in this preview</span></footer>
    </TablePanel>

    {/* product inside category">*/}
    {/* <section className="pos-categories__panel pos-categories__products-panel">
      <div className="pos-categories__panel-heading">
        <div><h2>Products</h2><p>{selectedCategory ? `In ${selectedCategory.name} and its subcategories` : 'Select a category to see its products.'}</p></div>
        <span className="pos-categories__count">{selectedProductCount} products</span>
      </div>
      {selectedCategory ? <div className="pos-categories__selected-category"><span className="pos-categories__dialog-icon">{selectedCategory.icon}</span><span><strong>{selectedCategory.name}</strong><small>{selectedProductCategories.length} categories included</small></span></div> : null}
      {selectedProducts.length ? <div className="pos-categories__product-grid">
        {selectedProducts.map(product => <article key={product.sku} className="pos-categories__product-card">
          <div className="pos-categories__product-photo" style={{ '--product-color': product.categoryColor } as CSSProperties}>
            <span className="pos-categories__product-photo-art" aria-hidden="true">{product.categoryIcon}</span>
            <span className={`pos-categories__product-status${product.status === 'Sold out' ? ' is-sold-out' : ''}`}>{product.status}</span>
            <small>Product photo</small>
          </div>
          <div className="pos-categories__product-card-info"><span><strong>{product.name}</strong><small>{product.categoryName}</small></span><b>${product.price.toFixed(2)}</b></div>
        </article>)}
      </div> : <div className="pos-categories__product-empty"><span>▦</span><strong>No products assigned</strong><p>Products assigned to this category or its subcategories will appear here.</p></div>}
      <footer className="pos-categories__panel-footer"><span>Showing <strong>{selectedProducts.length}</strong> preview products</span><span>Preview data</span></footer>
    </section> */}
    </div>

    {dialogOpen ? <div className="pos-categories__scrim" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setDialogOpen(false) }}>
      <section className="pos-categories__dialog" role="dialog" aria-modal="true" aria-labelledby="category-dialog-title">
        <header><div><span className="pos-categories__dialog-icon">▦</span><div><h2 id="category-dialog-title">{editingId ? 'Edit category' : 'New category'}</h2><p>Set up a group for products on your POS menu.</p></div></div><button type="button" aria-label="Close dialog" onClick={() => setDialogOpen(false)}><IconX /></button></header>
        <form onSubmit={saveCategory}>
          <label className="pos-categories__field"><span>Category name <b>*</b></span><TextField autoFocus value={name} onChange={event => { setName(event.target.value); setFormError('') }} placeholder="e.g. Seasonal drinks" hasError={Boolean(formError)} />{formError ? <small className="pos-categories__error">{formError}</small> : null}</label>
          <label className="pos-categories__field"><span>Category code</span><TextField value={code} onChange={event => setCode(event.target.value)} placeholder="e.g. BEV-010" /></label>
          <label className="pos-categories__field"><span>Item prefix <small>Optional</small></span><TextField value={itemPrefix} onChange={event => setItemPrefix(event.target.value)} placeholder="e.g. BEV" /></label>
          <label className="pos-categories__field"><span>Parent category <small>Optional</small></span><select value={parentId} onChange={event => setParentId(event.target.value)}><option value="">None — top-level category</option>{categories.filter(category => category.id !== editingId && !(editingId && getDescendantIds(editingId, categories).has(category.id))).map(category => <option key={category.id} value={category.id}>{'— '.repeat(getDepth(category.id, categories))}{category.name}</option>)}</select></label>
          <label className="pos-categories__field"><span>Description <small>Optional</small></span><textarea rows={3} value={description} onChange={event => setDescription(event.target.value)} placeholder="What products belong in this category?" /></label>
          <div className="pos-categories__dialog-actions"><Button variant="secondary" onClick={() => setDialogOpen(false)}>Cancel</Button><Button type="submit">Save category</Button></div>
        </form>
      </section>
    </div> : null}

  </main>
}
