import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { IconButton } from '@/components/ui/IconButton'
import { TextField } from '@/components/ui/TextField'
import { IconPlus, IconTrash, IconX } from '@/components/icons/Icons'
import { useCompanyStore } from '@/stores/companyStore'
import { normalizeSellingPrice } from '../services/itemForm'
import { fetchItemCompanyListings, saveItemCompanyListings, type ItemCompanyListing, type ItemResponse } from '../services/itemService'
import { fetchPosCatalog, type PosCatalogContext } from '../services/posCatalogService'

type Price = Omit<ItemCompanyListing['prices'][number], 'sellingPrice'> & { amount: string; key: number }
type Draft = Omit<ItemCompanyListing, 'prices'> & { prices: Price[] }
type Company = { id: string; name: string; catalogId?: number }

export function ItemCompanyDialog({ catalog, item, onClose, onSaved }: {
  catalog: PosCatalogContext
  item: ItemResponse
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const canManageCompanies = !item.ownerCatalogId || item.ownerCatalogId === catalog.catalogId
  const dialog = useRef<HTMLDialogElement>(null)
  const request = useRef<AbortController>(null)
  const key = useRef(0)
  const companies = useCompanyStore(state => state.companies)
  const [options, setOptions] = useState<Company[]>([])
  const [original, setOriginal] = useState<ItemCompanyListing[]>([])
  const [drafts, setDrafts] = useState<Record<number, Draft>>({})
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const element = dialog.current
    element?.showModal()
    return () => { element?.close(); previous?.focus() }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setLoadFailed(false)
    setError('')
    const choices = new Map(companies.filter(company => canManageCompanies || String(company.value) === catalog.id)
      .map(company => [String(company.value), company.label]))
    if (catalog.type !== 'central' && !choices.has(catalog.id)) choices.set(catalog.id, catalog.id)
    const signals = controller.signal
    void Promise.all([
      fetchItemCompanyListings(catalog, item.id, signals),
      Promise.all(Array.from(choices, async ([id, name]): Promise<Company> => {
        try {
          const scope = catalog.type === 'company' && id === catalog.id ? catalog : await fetchPosCatalog({ type: 'company', id }, signals)
          return { id, name, catalogId: scope.catalogId }
        } catch {
          return { id, name }
        }
      })),
    ]).then(([listings, available]) => {
      if (signals.aborted) return
      setOptions(available)
      setOriginal(listings)
      setDrafts(Object.fromEntries(listings.map(row => [row.catalogId, {
        ...row,
        prices: row.prices.map(price => ({ ...price, amount: price.sellingPrice.toFixed(2), key: ++key.current })),
      }])))
    }).catch(() => {
      if (!signals.aborted) setLoadFailed(true)
    }).finally(() => {
      if (!signals.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [catalog, companies, item.id, canManageCompanies, retry])

  function patch(id: number, change: Partial<Draft>) {
    setError('')
    setDrafts(current => ({ ...current, [id]: { ...current[id], ...change } }))
  }

  function toggle(id: number) {
    const row = drafts[id]
    if (row) {
      patch(id, { enabled: !row.enabled })
      return
    }
    setError('')
    setDrafts(current => ({ ...current, [id]: { catalogId: id, enabled: true, revision: null, prices: [] } }))
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const signal = request.current?.signal
    if (!signal || signal.aborted || saving || loading || loadFailed) return
    setError('')
    const changes: ItemCompanyListing[] = []
    for (const company of options) {
      if (!company.catalogId) continue
      const row = drafts[company.catalogId]
      const before = original.find(entry => entry.catalogId === company.catalogId)
      if (!row?.enabled) {
        if (before?.enabled) changes.push({ ...before, enabled: false })
        continue
      }
      if (company.catalogId !== catalog.catalogId) {
        if (!before?.enabled) changes.push({ catalogId: row.catalogId, enabled: true, revision: row.revision, prices: [] })
        continue
      }
      const prices: ItemCompanyListing['prices'] = []
      const names = new Set<string>()
      for (const price of row.prices) {
        const name = price.priceName.trim()
        const amount = normalizeSellingPrice(price.amount)
        if (!name || names.has(name.toLowerCase()) || amount === null) {
          setError(t('pos.companyListingInvalidPrice', { company: company.name }))
          return
        }
        names.add(name.toLowerCase())
        prices.push({ id: price.id, priceName: name, sellingPrice: Number(amount), isDefault: price.isDefault })
      }
      if (prices.filter(price => price.isDefault).length !== 1) {
        setError(t('pos.companyListingInvalidPrice', { company: company.name }))
        return
      }
      const samePrices = before && before.prices.length === prices.length && before.prices.every(old =>
        prices.some(price => price.id === old.id && price.priceName === old.priceName
          && price.sellingPrice === old.sellingPrice && price.isDefault === old.isDefault))
      if (!before?.enabled || !samePrices) {
        changes.push({ catalogId: row.catalogId, enabled: true, revision: row.revision, prices })
      }
    }
    if (catalog.type !== 'central' && !Object.values(drafts).some(row => row.enabled)) {
      setError(t('pos.companyListingKeepOne'))
      return
    }
    if (!changes.length) { onClose(); return }
    setSaving(true)
    try {
      await saveItemCompanyListings(catalog, item.id, changes, signal)
      if (!signal.aborted) onSaved()
    } catch (failure) {
      if (!signal.aborted) setError(failure instanceof Error ? failure.message : t('pos.companyListingSaveFailed'))
    } finally {
      if (!signal.aborted) setSaving(false)
    }
  }

  return <dialog ref={dialog} className="pos-company-listing" aria-labelledby="item-company-title"
    onCancel={event => { event.preventDefault(); if (!saving) onClose() }}>
    <section className="pos-items__dialog">
      <header>
        <div><h2 id="item-company-title">{t(catalog.type === 'central' ? 'pos.manageItemListings' : 'pos.editItemCompaniesAndPrices')} · {item.name}</h2></div>
        <button type="button" disabled={saving} aria-label={t('pos.closeDialog')} onClick={onClose}><IconX /></button>
      </header>
      <form id="item-company-form" onSubmit={save}>
        {loading && <p role="status">{t('pos.companyListingLoading')}</p>}
        {loadFailed && <div role="alert">
          <p>{t('pos.companyListingLoadFailed')}</p>
          <Button variant="secondary" onClick={() => setRetry(value => value + 1)}>{t('pos.reloadList')}</Button>
        </div>}
        {!loading && !loadFailed && <>
          <div className="pos-company-listing__choices" role="group" aria-label={t('pos.companyListingCompanies')}>
            {options.map(company => <Button key={company.id}
              variant={company.catalogId && drafts[company.catalogId]?.enabled ? 'primary' : 'secondary'}
              aria-pressed={!!company.catalogId && !!drafts[company.catalogId]?.enabled}
              disabled={saving || !company.catalogId || !canManageCompanies || company.catalogId === catalog.catalogId}
              onClick={() => { if (company.catalogId) toggle(company.catalogId) }}>{company.name}</Button>)}
          </div>
          {options.some(company => !company.catalogId) && <p role="status">{t('pos.companyListingUnavailable')}</p>}
          {options.map(company => {
            const id = company.catalogId
            const row = id && drafts[id]
            if (id !== catalog.catalogId || !row || !row.enabled) return null
            const patchPrice = (priceKey: number, change: Partial<Price>) => patch(id, {
              prices: row.prices.map(price => price.key === priceKey ? { ...price, ...change } : price),
            })
            return <fieldset key={id}>
              <legend>{company.name}</legend>
              <div className="pos-items__price-head" aria-hidden="true">
                <span>{t('pos.priceName')}</span><span>{t('pos.sellingPrice')}</span><span>{t('pos.default')}</span><span />
              </div>
              {row.prices.map((price, index) => <div className="pos-items__price-row" key={price.key}>
                <TextField aria-label={t('pos.priceNameNumber', { number: index + 1 })} value={price.priceName}
                  required maxLength={50} disabled={saving} onChange={event => patchPrice(price.key, { priceName: event.target.value })} />
                <TextField aria-label={t('pos.sellingPriceNumber', { number: index + 1 })} value={price.amount}
                  inputMode="decimal" required disabled={saving || item.productMode === 'CHOOSER'}
                  onChange={event => patchPrice(price.key, { amount: event.target.value })} />
                <label className="pos-items__default-choice">
                  <input type="radio" name={`item-company-default-${id}`} checked={price.isDefault} disabled={saving}
                    aria-label={t('pos.defaultPriceNumber', { number: index + 1 })}
                    onChange={() => patch(id, { prices: row.prices.map(value => ({ ...value, isDefault: value.key === price.key })) })} />
                </label>
                <IconButton label={t('pos.removePriceNumber', { number: index + 1 })} variant="ghost" className="pos-items__remove-price"
                  disabled={saving || row.prices.length === 1}
                  onClick={() => patch(id, { prices: row.prices.filter(value => value.key !== price.key).map((value, position) => ({
                    ...value, isDefault: value.isDefault || (price.isDefault && position === 0),
                  })) })}><IconTrash /></IconButton>
              </div>)}
              <Button variant="secondary" disabled={saving} onClick={() => patch(id, {
                prices: [...row.prices, { id: null, priceName: '', amount: item.productMode === 'CHOOSER' ? '0.00' : '', isDefault: false, key: ++key.current }],
              })}><IconPlus /> {t('pos.addPrice')}</Button>
            </fieldset>
          })}
        </>}
        {error && <p className="pos-items__page-error" role="alert">{error}</p>}
      </form>
      <footer className="pos-items__dialog-actions">
        <Button variant="secondary" disabled={saving} onClick={onClose}>{t('pos.cancel')}</Button>
        <Button type="submit" form="item-company-form" disabled={saving || loading || loadFailed}>
          {t(saving ? 'pos.saving' : 'pos.saveItem')}
        </Button>
      </footer>
    </section>
  </dialog>
}
