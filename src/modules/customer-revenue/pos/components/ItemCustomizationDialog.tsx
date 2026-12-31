import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { fetchAssignedItemClass, fetchItemClass } from '../services/itemClassService'
import { customizeItem, modifierOptions, type ModifierGroup, type ModifierSelection } from '../services/itemCustomization'
import { itemImagePath, type ItemResponse } from '../services/itemService'
import type { PosCatalogContext } from '../services/posCatalogService'
import { normalizeSellingPrice } from '../services/itemForm'
import { TextField } from '@/components/ui/TextField'
import './ItemCustomizationDialog.css'

type Result = ReturnType<typeof customizeItem> & { name: string }
export function ItemCustomizationDialog({ item, items, catalog, onClose, onAdd, initialName, initialBasePrice, initialSelection = {}, initialQuantity = 1, initialRemark = '', editing = false, showImages = true, busy = false, saveError = '' }: {
  item: ItemResponse; items: ItemResponse[]; catalog: PosCatalogContext
  onClose: () => void; onAdd: (result: Result, quantity: number, remark: string) => void
  initialName?: string; initialBasePrice?: number; initialRemark?: string
  busy?: boolean; saveError?: string
  showImages?: boolean; initialSelection?: ModifierSelection; initialQuantity?: number; editing?: boolean
}) {
  const { t } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const [groups, setGroups] = useState<ModifierGroup[]>([])
  const [selection, setSelection] = useState<ModifierSelection>(initialSelection)
  const [name, setName] = useState(initialName ?? item.name)
  const [amount, setAmount] = useState(initialBasePrice === undefined ? undefined : (initialBasePrice / 100).toFixed(2))
  const [quantity, setQuantity] = useState(initialQuantity)
  const [remark, setRemark] = useState(initialRemark)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [attempted, setAttempted] = useState(false)
  const [submitMessage, setSubmitMessage] = useState('')
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    dialog.current?.showModal()
    return () => { dialog.current?.close(); previous?.focus() }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setFailed(false)
    void Promise.all([...item.classAssignments].sort((a, b) => a.displayOrder - b.displayOrder).map(async assignment => ({
      assignment, detail: await ((item.assignmentCatalogId ?? item.ownerCatalogId ?? catalog?.catalogId) !== catalog?.catalogId
        ? fetchAssignedItemClass(catalog, item, assignment.classId, controller.signal)
        : fetchItemClass(catalog, assignment.classId, controller.signal)),
    }))).then(rows => { if (!controller.signal.aborted) setGroups(rows) })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [item, catalog, retry])
  const normalized = amount === undefined ? null : normalizeSellingPrice(amount)
  const override = normalized === null ? undefined : Math.round(Number(normalized) * 100)
  const result = customizeItem(item, groups, selection, items, override)
  const editableName = item.openItem && item.allowNameOverride
  const invalidName = editableName && (!name.trim() || name.length > 150)
  const invalidPrice = item.openItem && ((amount !== undefined && normalized === null) || result.basePrice <= 0)
  function submit() {
    if (busy) return
    setAttempted(true)
    setSubmitMessage('')
    if (loading) { setSubmitMessage(t('pos.loadingClasses')); return }
    if (failed) { setSubmitMessage(t('pos.classLoadFailed')); return }
    if (invalidName || invalidPrice) return
    if (!result.valid) {
      const missing = groups.find(group => (selection[group.detail.id]?.length ?? 0) < group.assignment.minSelection)
      const fieldset = missing && dialog.current?.querySelector<HTMLElement>(`[data-class-id="${missing.detail.id}"]`)
      if (fieldset) { fieldset.scrollIntoView({ block: 'nearest' }); fieldset.focus({ preventScroll: true }) }
      return
    }
    onAdd({ ...result, name: editableName ? name.trim() : item.name }, quantity, remark.trim())
  }
  const money = (cents: number) => `RM ${(cents / 100).toFixed(2)}`
  return <dialog ref={dialog} className="pos-customize" data-open-only={item.openItem && !item.classAssignments.length} data-images={showImages} aria-labelledby="pos-customize-title" onCancel={event => { event.preventDefault(); onClose() }}>
    <header><h2 id="pos-customize-title">{item.name}</h2><button type="button" onClick={onClose} aria-label={t('pos.closeDialog')}>×</button></header>
    <div className="pos-customize__body">
      <aside>{showImages && (!item.openItem || item.hasImage) && <div className="pos-customize__hero">{item.hasImage && <img src={itemImagePath(catalog, item.id)} alt="" onError={event => { event.currentTarget.style.display = 'none' }} />}</div>}<strong>{item.name}</strong>
        <p>{item.shortDescription || item.description}</p>
        {result.labels.map(label => <p key={label}>{label}</p>)}
        {item.openItem && <small>{t('pos.defaultPrice')}</small>}
        <strong className="pos-customize__price">{money(Math.round((item.prices.find(price => price.isDefault)?.sellingPrice ?? 0) * 100))}</strong>
      </aside>
      <div className="pos-customize__groups">
        {item.openItem && <div className="pos-customize__open">
          {editableName && <label>{t('pos.itemName')}
            <TextField value={name} maxLength={150} onFocus={event => event.target.select()}
              aria-invalid={attempted && invalidName} onChange={event => setName(event.target.value)} />
          </label>}
          {attempted && invalidName && <p role="alert" className="pos-customize__validation">{t('pos.openInvalidName')}</p>}
          <label>{t('pos.openBasePrice')}
            <TextField inputMode="decimal" placeholder="0.00" maxLength={32} onFocus={event => event.target.select()}
              value={amount ?? (result.basePrice / 100).toFixed(2)} aria-invalid={attempted && invalidPrice}
              onChange={event => setAmount(event.target.value)} />
          </label>
          {attempted && invalidPrice && <p role="alert" className="pos-customize__validation">{t('pos.openInvalidPrice')}</p>}
        </div>}
        {loading && <p role="status">{t('pos.loadingClasses')}</p>}
        {failed && <p role="alert">{t('pos.classLoadFailed')} <button type="button" onClick={() => setRetry(value => value + 1)}>{t('pos.retry')}</button></p>}
        {submitMessage && <p role="alert">{submitMessage}</p>}
        {attempted && !loading && !failed && !result.valid && <p className="pos-customize__validation" role="alert">{t('pos.completeRequiredModifiers')}</p>}
        {!loading && !failed && groups.map(group => {
          const { detail, assignment } = group
          const chosen = selection[detail.id] ?? []
          const options = modifierOptions(group, items)
          const missing = attempted && chosen.length < assignment.minSelection
          return <fieldset data-kind={detail.classType} data-class-id={detail.id} data-invalid={missing} tabIndex={-1} aria-describedby={missing ? `modifier-error-${detail.id}` : undefined} key={detail.id} disabled={detail.status !== 'ACTIVE'}>
            <legend><span>{detail.name}</span><small>{t('pos.modifierRange', { min: assignment.minSelection, max: assignment.maxSelection })}</small></legend>
            <div className="pos-customize__options">{options.map(option => {
              const subitem = items.find(row => row.id === option.itemId)
              const selected = chosen.includes(option.id)
              const price = assignment.pricingMode === 'INCLUDED' ? 0 : assignment.pricingMode === 'ITEM_PRICE'
                ? Math.round((subitem?.prices.find(row => row.isDefault)?.sellingPrice ?? 0) * 100) : Math.round(option.additionalPrice * 100)
              return <label key={option.id} data-photo={showImages && !!subitem?.hasImage} data-selected={selected}>
                <input type={assignment.maxSelection === 1 ? 'radio' : 'checkbox'} name={'modifier-' + detail.id} checked={selected}
                  disabled={!selected && assignment.maxSelection > 1 && chosen.length >= assignment.maxSelection}
                  onClick={() => { if (selected && assignment.maxSelection === 1 && assignment.minSelection === 0) setSelection(current => ({ ...current, [detail.id]: [] })) }}
                  onChange={() => setSelection(current => ({ ...current, [detail.id]: assignment.maxSelection === 1 ? [option.id] : selected ? chosen.filter(id => id !== option.id) : [...chosen, option.id] }))} />
                {showImages && subitem?.hasImage && detail.classType === 'ITEM' && <span className="pos-customize__option-image">{subitem?.hasImage && <img loading="lazy" src={itemImagePath(catalog, subitem.id)} alt="" onError={event => { event.currentTarget.style.display = 'none' }} />}</span>}
                <span className="pos-customize__option-name">{option.remarkText ?? subitem?.name}</span><small>{price ? `${assignment.pricingMode === 'ADDITIONAL_PRICE' ? '+ ' : ''}${money(price)}` : t('pos.modifierFree')}</small>
              </label>
            })}</div>
            {missing && <p id={`modifier-error-${detail.id}`} className="pos-customize__validation">{t('pos.requiredModifier', { name: detail.name, min: assignment.minSelection })}</p>}
            {(!options.length || detail.status !== 'ACTIVE') && <p role="alert">{t('pos.modifierUnavailable')}</p>}
          </fieldset>
        })}
        <label className="pos-customize__remark">{t('pos.foodRemark')}<textarea rows={3} maxLength={500} value={remark} onChange={event => setRemark(event.target.value)} placeholder={t('pos.foodRemarkPlaceholder')} /></label>
      </div>
    </div>
    {saveError && <p role="alert">{saveError}</p>}
    <footer><span aria-live="polite">{invalidPrice ? t('pos.openEnterPrice') : money(result.price * quantity)}</span>
      <div className="pos-customize__quantity"><button type="button" disabled={quantity <= 1} aria-label={t('pos.decreaseQuantity')} onClick={() => setQuantity(value => value - 1)}>−</button><span aria-live="polite">{quantity}</span><button type="button" aria-label={t('pos.increaseQuantity')} onClick={() => setQuantity(value => value + 1)}>+</button></div>
      <button type="button" disabled={busy} onClick={submit}>{t(editing ? 'pos.saveOrderLine' : 'pos.addCustomizedItem')}</button></footer>
  </dialog>
}
