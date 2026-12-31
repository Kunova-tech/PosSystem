import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { apiRequest } from '@/services/httpClient'
import { useCompanyStore } from '@/stores/companyStore'
import { fetchPosCatalog } from '../services/posCatalogService'
import type { ItemResponse } from '../services/itemService'

type Book = { id: string | null; name: string; revision: number; itemIds: number[]; catalogIds: number[] }
const endpoint = '/api/item-library/1/menu-books'
const empty: Book = { id: null, name: '', revision: 0, itemIds: [], catalogIds: [] }

export function MenuBooks({ items, onFilter, disabled }: {
  items: ItemResponse[]
  onFilter: (ids: Set<number> | null) => void
  disabled: boolean
}) {
  const { t } = useTranslation()
  const companies = useCompanyStore(state => state.companies)
  const [books, setBooks] = useState<Book[]>([])
  const [selected, select] = useState('')
  const [draft, edit] = useState<Book | null>(null)
  const [outlets, setOutlets] = useState<{ id: number; name: string }[]>([])
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [retry, reload] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const current = books.find(book => book.id === selected)
  const open = !!draft

  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    setError('')
    apiRequest<Book[]>(endpoint, { signal, cache: 'no-store' }).then(rows => {
      if (!signal.aborted) setBooks(rows)
    }).catch(reason => { if (!signal.aborted) setError(reason.message) })
    return () => controller.abort()
  }, [retry])

  useEffect(() => {
    onFilter(current ? new Set(current.itemIds) : null)
  }, [current, onFilter])

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    const element = dialog.current
    element?.showModal()
    setSearch('')
    setOutlets([])
    Promise.all(companies.map(async company => {
      const scope = await fetchPosCatalog({ type: 'company', id: String(company.value) }, controller.signal)
      return { id: scope.catalogId, name: company.label }
    })).then(rows => {
      if (!controller.signal.aborted) setOutlets(rows)
    }).catch(reason => { if (!controller.signal.aborted) setError(reason.message) })
    return () => { controller.abort(); element?.close() }
  }, [open, companies])

  function toggle(field: 'itemIds' | 'catalogIds', id: number) {
    if (!draft) return
    const ids = draft[field]
    edit({ ...draft, [field]: ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id] })
  }

  async function save() {
    if (!draft || saving) return
    setSaving(true)
    setError('')
    try {
      const body = { ...draft, name: draft.name.trim() }
      const id = await apiRequest<string>(endpoint, { method: 'PUT', body })
      const saved = { ...body, id, revision: body.revision + 1 }
      setBooks(rows => [...rows.filter(row => row.id !== id), saved])
      select(id)
      edit(null)
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return <div className="menu-books">
    <strong>{t('pos.books')}</strong>
    <select aria-label={t('pos.books')} value={selected} onChange={event => select(event.target.value)}>
      <option value="">{t('pos.bookAll')}</option>
      {books.map(book => <option key={book.id} value={book.id!}>{book.name} ({book.itemIds.length})</option>)}
    </select>
    <Button variant="secondary" disabled={disabled || !!error} onClick={() => edit(empty)}>{t('pos.bookNew')}</Button>
    {current && <Button disabled={disabled || !!error} onClick={() => edit(current)}>{t('pos.bookEdit')}</Button>}
    {!draft && error && <><span role="alert">{error}</span><Button onClick={() => reload(retry + 1)}>{t('pos.retry')}</Button></>}
    {draft && <dialog ref={dialog} aria-label={t('pos.books')} onCancel={event => {
      event.preventDefault()
      if (!saving) { edit(null); setError('') }
    }}>
      <form onSubmit={event => { event.preventDefault(); void save() }}>
        <h2>{t(draft.id ? 'pos.bookEdit' : 'pos.bookNew')}</h2>
        <input required maxLength={100} placeholder={t('pos.bookName')} aria-label={t('pos.bookName')}
          value={draft.name} onChange={event => edit({ ...draft, name: event.target.value })} />
        <div className="menu-books__grid">
          <section><strong>{t('pos.bookItems')} ({draft.itemIds.length})</strong>
            <input type="search" placeholder={t('pos.bookSearch')} value={search} onChange={event => setSearch(event.target.value)} />
            <div>{items.filter(item => (item.code + ' ' + item.name).toLowerCase().includes(search.trim().toLowerCase()))
              .map(item => <label key={item.id}><input type="checkbox" checked={draft.itemIds.includes(item.id)}
                onChange={() => toggle('itemIds', item.id)} />{item.code} · {item.name}</label>)}</div>
          </section>
          <section><strong>{t('pos.bookOutlets')} ({draft.catalogIds.length})</strong>
            <div>{outlets.map(row => <label key={row.id}><input type="checkbox" checked={draft.catalogIds.includes(row.id)}
              onChange={() => toggle('catalogIds', row.id)} />{row.name}</label>)}</div>
          </section>
        </div>
        {error && <p role="alert">{error}</p>}
        <footer><Button type="button" variant="secondary" disabled={saving} onClick={() => { edit(null); setError('') }}>{t('pos.bookCancel')}</Button>
          <Button type="submit" disabled={saving || !draft.name.trim() || outlets.length !== companies.length}>{t('pos.bookSave')}</Button></footer>
      </form>
    </dialog>}
  </div>
}
