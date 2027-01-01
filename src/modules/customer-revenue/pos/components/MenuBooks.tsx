import { useEffect, useState } from 'react'
import { IconPlus } from '@/components/icons/Icons'
import { SidebarSelect } from '@/components/navigation/SidebarSelect'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { GlassFormDialog } from '@/components/ui/GlassFormDialog'
import { CheckList } from '@/components/ui/CheckList'
import { TextField } from '@/components/ui/TextField'
import { SearchField } from '@/components/ui/SearchField'
import { apiRequest } from '@/services/httpClient'
import { useCompanyStore } from '@/stores/companyStore'
import { fetchPosCatalog } from '../services/posCatalogService'
import type { ItemResponse } from '../services/itemService'

type Book = { id: string | null; name: string; revision: number; itemIds: number[]; catalogIds: number[] }
const endpoint = '/api/item-library/1/menu-books'
const empty: Book = { id: null, name: '', revision: 0, itemIds: [], catalogIds: [] }

export function MenuBooks({ items, onFilter }: {
  items: ItemResponse[]
  onFilter: (ids: Set<number> | null) => void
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
    setSearch('')
    setOutlets([])
    Promise.all(companies.map(async company => {
      const scope = await fetchPosCatalog({ type: 'company', id: String(company.value) }, controller.signal)
      return { id: scope.catalogId, name: company.label }
    })).then(rows => {
      if (!controller.signal.aborted) setOutlets(rows)
    }).catch(reason => { if (!controller.signal.aborted) setError(reason.message) })
    return () => controller.abort()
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
    <div className="menu-books__filter">
      <label htmlFor="pos-menu-book"><strong>{t('pos.books')}</strong></label>
      <SidebarSelect menuPortal hideLabel id="pos-menu-book" label={t('pos.books')} value={selected} onChange={select}
        options={[{ value: '', label: t('pos.bookAll') }, ...books.map(book => ({
          value: book.id!, label: `${book.name} (${book.itemIds.length})`,
        }))]} />
    </div>
    {current && <Button disabled={!!error} onClick={() => edit(current)}>{t('pos.bookEdit')}</Button>}
    <Button variant="secondary" disabled={!!error} onClick={() => edit(empty)}><IconPlus /> {t('pos.bookNew')}</Button>
    {!draft && error && <><span role="alert">{error}</span><Button onClick={() => reload(retry + 1)}>{t('pos.retry')}</Button></>}
    {draft && <GlassFormDialog open className="menu-book-editor" title={t(draft.id ? 'pos.bookEdit' : 'pos.bookNew')}
      busy={saving} error={error} confirmDisabled={!draft.name.trim() || outlets.length !== companies.length}
      confirmLabel={t('pos.bookSave')} cancelLabel={t('pos.bookCancel')} onConfirm={save}
      onCancel={() => { edit(null); setError('') }}
      description={<>
        <div className="menu-book-editor__name">
          <label htmlFor="menu-book-name">{t('pos.bookName')}</label>
          <TextField id="menu-book-name" required maxLength={100} value={draft.name} disabled={saving}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing && draft.name.trim() && outlets.length === companies.length) void save()
            }}
            onChange={event => edit({ ...draft, name: event.target.value })} />
        </div>
        <div className="menu-book-editor__panels">
          <section>
            <h3>{t('pos.bookItems')} <span>{draft.itemIds.length}</span></h3>
            <SearchField aria-label={t('pos.bookSearch')} placeholder={t('pos.bookSearch')} value={search}
              onChange={event => setSearch(event.target.value)} />
            <div className="menu-book-editor__list">
              <CheckList ariaLabel={t('pos.bookItems')} emptyLabel={t('pos.noItemsFound')} disabled={saving}
                items={items.filter(item => (item.code + ' ' + item.name).toLowerCase().includes(search.trim().toLowerCase()))
                  .map(item => ({ value: String(item.id), label: item.name, hint: item.code }))}
                selected={draft.itemIds.map(String)} onToggle={id => toggle('itemIds', Number(id))} />
            </div>
          </section>
          <section>
            <h3>{t('pos.bookOutlets')} <span>{draft.catalogIds.length}</span></h3>
            <div className="menu-book-editor__list">
              <CheckList ariaLabel={t('pos.bookOutlets')} emptyLabel={error ? '—' : t(companies.length ? 'pos.loadingPosCatalog' : 'pos.bookNoOutlets')}
                disabled={saving} items={outlets.map(row => ({ value: String(row.id), label: row.name }))}
                selected={draft.catalogIds.map(String)} onToggle={id => toggle('catalogIds', Number(id))} />
            </div>
          </section>
        </div>
      </>} />}
  </div>
}
