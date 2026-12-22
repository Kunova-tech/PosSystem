import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { IconAlertTriangle, IconChevronDown, IconEye, IconFolder, IconPencil, IconPlus, IconTrash } from '@/components/icons/Icons'
import { Button } from '@/components/ui/Button'
import { IconButton } from '@/components/ui/IconButton'
import { ItemClassNotice } from './ItemClassNotice'
import { SearchField } from '@/components/ui/SearchField'
import { SelectField } from '@/components/ui/SelectField'
import { TextField } from '@/components/ui/TextField'
import { ApiError } from '@/services/httpClient'
import type { PosCatalogContext } from '../services/posCatalogService'
import { buildClassRequest, classToDraft, newClassOptions, type OptionDraft } from '../services/itemClassForm'
import { fetchSelectableItems, saveItemClass, type ClassDetail, type SelectableItem } from '../services/itemClassService'
import type { ItemResponse } from '../services/itemService'
import { useRowReorder } from '../hooks/useRowReorder'

type Props = {
  catalog: PosCatalogContext
  detail?: ClassDetail
  items: ItemResponse[] | null
  usageFailed: boolean
  retryUsage: () => void
  onToggle: () => void
  onDelete: () => void
  busy: boolean
  checkingUsage: boolean
  requiredBy: ItemResponse[]
  onBusy: (busy: boolean) => void
  dirty: boolean
  onDirty: (dirty: boolean) => void
  onClose: () => void
  onSaved: (row: ClassDetail) => void
}

export function ItemClassEditor({ catalog, detail, items: products, usageFailed, retryUsage, requiredBy,
  onToggle, onDelete, busy: saving, checkingUsage, onBusy, dirty, onDirty, onClose, onSaved }: Props) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(() => classToDraft(detail))
  const [items, setItems] = useState<SelectableItem[]>([])
  const [loading, setLoading] = useState(draft.classType === 'ITEM')
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [error, setError] = useState('')
  const [viewing, setViewing] = useState(false)
  const [showInfo, setShowInfo] = useState(!detail)
  const [picking, setPicking] = useState(false)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [remark, setRemark] = useState('')
  const [price, setPrice] = useState('0.00')
  const baseline = useRef(draft)
  const pending = selected.length > 0 || !!remark.trim() || (price !== '0.00' && Number(price) !== 0)
  const changed = pending || JSON.stringify(baseline.current) !== JSON.stringify(draft)
  useEffect(() => { onDirty(changed) }, [changed, onDirty])
  const write = useRef<AbortController | null>(null)
  const next = useRef(0)
  const reorder = useRowReorder(draft.options, saving || viewing, options => {
    setDraft(current => ({ ...current, options }))
  })
  const isItem = draft.classType === 'ITEM'
  const typeLabel = t(isItem ? 'pos.item' : 'pos.classRemark')
  const statusLabel = (status: string) => t(status === 'ACTIVE' ? 'pos.active' : 'pos.inactive')

  useEffect(() => () => write.current?.abort(), [])
  useEffect(() => {
    if (!isItem) return
    const controller = new AbortController()
    setLoading(true)
    setFailed(false)
    fetchSelectableItems(catalog, controller.signal)
      .then(rows => { if (!controller.signal.aborted) setItems(rows) })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [catalog, isItem, retry])

  function change(key: string, patch: Partial<OptionDraft>) {
    setDraft(current => ({ ...current, options: current.options.map(row => row.key === key ? { ...row, ...patch } : row) }))
  }

  function resetEntry() {
    setPicking(false)
    setSelected([])
    setQuery('')
    setRemark('')
    setPrice('0.00')
    setError('')
  }

  function add() {
    if (saving || viewing) return
    try {
      const options = newClassOptions(draft, isItem ? selected : [remark], price, next.current)
      next.current += options.length
      setDraft({ ...draft, options: [...draft.options, ...options] })
      resetEntry()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'pos.invalidClassOption')
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (write.current || saving || viewing) return
    if (pending) { setError('pos.classPendingOption'); return }
    let body
    try { body = buildClassRequest(draft) }
    catch (e) {
      if (e instanceof Error && e.message === 'pos.invalidClass') setShowInfo(true)
      setError(e instanceof Error ? e.message : 'pos.invalidClass')
      return
    }
    const controller = new AbortController()
    write.current = controller
    onBusy(true)
    setError('')
    try {
      const saved = await saveItemClass(catalog, detail?.id, body, controller.signal)
      if (!controller.signal.aborted) onSaved(saved)
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(e instanceof ApiError && e.status === 409 ? 'pos.classConflict' : 'pos.classSaveFailed')
      }
    } finally {
      write.current = null
      if (!controller.signal.aborted) onBusy(false)
    }
  }

  const choices = items.map(item => ({ value: String(item.id), label: item.code + ' · ' + item.name }))
  const existing = new Set(draft.options.map(row => row.source))
  const matching = choices.filter(choice => !existing.has(choice.value)
    && choice.label.toLowerCase().includes(query.trim().toLowerCase()))
  const linked = detail ? products?.filter(item => item.classAssignments.some(row => row.classId === detail.id)) : []
  const requiredIds = new Set(requiredBy.map(item => item.id))
  const blocked = requiredIds.size > 0
  const usage = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (blocked && usage.current) usage.current.open = true
  }, [blocked])
  const priceInput = <label className="pos-classes__price">{t('pos.classPrice')}
    <TextField inputMode="decimal" value={price} disabled={saving} onFocus={event => event.target.select()}
      onChange={event => setPrice(event.target.value)} /></label>

  return <form className="pos-classes__editor" id="class-form" onSubmit={submit} onKeyDown={event => {
    if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return
    if (event.target.closest('.pos-classes__entry')) {
      event.preventDefault()
      if (!event.nativeEvent.isComposing && !isItem) add()
    } else if (event.target.closest('.ui-picker')) event.preventDefault()
  }}>
    <div className="pos-classes__scroll">
      <div className="pos-classes__heading">
        <div><h2>{detail ? draft.name || detail.name : t('pos.addClass')}
          {detail && !viewing && <IconButton variant="ghost" label={t(showInfo ? 'pos.collapse' : 'pos.editClass')}
            aria-expanded={showInfo} onClick={() => setShowInfo(!showInfo)}>
            {showInfo ? <IconChevronDown /> : <IconPencil />}
          </IconButton>}
        </h2>
          {detail && <small>{draft.code || detail.code} · {typeLabel}</small>}</div>
        {detail && <div className="pos-classes__actions">
          <label className="pos-classes__status">
            <span role="status">{saving && !write.current ? t('pos.saving')
              : checkingUsage ? t('pos.checkingClassUsage') : statusLabel(detail.status)}</span>
            <button type="button" role="switch" className="pos-class-switch" aria-checked={detail.status === 'ACTIVE'}
              aria-label={t('pos.nameActive', { name: detail.name })} disabled={saving || checkingUsage || dirty || viewing}
              onClick={() => {
                if (blocked && usage.current) usage.current.open = true
                onToggle()
              }} />
          </label>
          <IconButton label={t(viewing ? 'pos.editClass' : 'pos.viewClass')} disabled={saving || dirty}
            onClick={() => { setViewing(!viewing); setError('') }}>
            {viewing ? <IconPencil /> : <IconEye />}
          </IconButton>
          {!viewing && detail.status === 'INACTIVE' && <Button size="icon" variant="ghost" disabled={saving || dirty}
            className="pos-classes__delete" title={t('pos.deleteName', { name: detail.name })}
            aria-label={t('pos.deleteName', { name: detail.name })} onClick={onDelete}><IconTrash /></Button>}
        </div>}
      </div>
      {viewing ? <p>{draft.description}</p> : showInfo && <div className="pos-classes__info">
        <label>{t('pos.className')}<TextField required maxLength={150} disabled={saving} value={draft.name}
          onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        <label>{t('pos.classCode')}<TextField required maxLength={50} disabled={saving} value={draft.code}
          onChange={event => setDraft({ ...draft, code: event.target.value })} /></label>
        <div><span>{t('pos.classType')}</span>
          <div className="pos-classes__types" role="group" aria-label={t('pos.classType')}>{(['ITEM', 'REMARK'] as const).map(type =>
            <button type="button" key={type} aria-pressed={type === draft.classType}
              disabled={saving || !!detail?.options.length || !!draft.options.length || pending}
              onClick={() => { resetEntry(); setDraft({ ...draft, classType: type }) }}>
              {type === 'ITEM' ? <IconFolder /> : <span aria-hidden="true">Aa</span>}
              {t(type === 'ITEM' ? 'pos.item' : 'pos.classRemark')}
            </button>)}</div>
        </div>
        <label className="pos-classes__description">
          <span>{t('pos.description')} <small>({t('pos.optional')})</small></span>
          <TextField maxLength={255} disabled={saving} value={draft.description}
            onChange={event => setDraft({ ...draft, description: event.target.value })} />
        </label>
      </div>}
      {detail && (linked ? <details ref={usage} className="pos-classes__usage">
        <summary>
          {blocked && <IconAlertTriangle className="pos-classes__warning" />}
          <strong>{t('pos.classUsage')} <span className="pos-class-count">{linked.length}</span></strong>
          {blocked ? <span role="alert">{t('pos.classDeactivateBlocked')}</span>
            : <span className="pos-classes__usage-preview" aria-hidden="true">
              {linked.length ? linked.slice(0, 2).map(item => item.name).join(' · ') : t('pos.classUsageEmpty')}
              {linked.length > 2 && ' +' + (linked.length - 2)}
            </span>}
          <IconChevronDown />
        </summary>
        {linked.length ? <ul className="pos-classes__linked-list">
          {linked.map(item => <li key={item.id} className="pos-classes__linked-item">
            <span>{item.name}</span>
            <small>{item.code}</small>
            {requiredIds.has(item.id) && <span className="pos-classes__required">{t('pos.assignmentRequired')}</span>}
          </li>)}
        </ul> : <div className="pos-classes__usage-help">{t('pos.classUsageEmpty')}</div>}
        {blocked && <div className="pos-classes__usage-help">{t('pos.classRemoveRequirement')}</div>}
      </details> : usageFailed ? <ItemClassNotice>{t('pos.classUsageFailed')}
        <Button variant="ghost" onClick={retryUsage}>{t('pos.retry')}</Button></ItemClassNotice>
        : <span className="pos-class-loading__bar" role="status" aria-label={t('pos.loadingItems')} />)}
      <div className="pos-classes__heading">
        <h3 aria-busy={isItem && loading}>{t('pos.classOptions')} <span className="pos-class-count">{draft.options.length}</span></h3>
        {!viewing && isItem && <Button variant="secondary" disabled={saving || loading || failed || !items.length}
          onClick={() => picking ? resetEntry() : setPicking(true)}>
          {!picking && <IconPlus />}{t(picking ? 'pos.cancel' : 'pos.addClassOption')}</Button>}
      </div>
      {!viewing && (!isItem || picking) && <div className="pos-classes__entry">
        {isItem ? <>
          <SearchField aria-label={t('pos.searchItems')} placeholder={t('pos.searchItems')}
            value={query} disabled={saving} onChange={event => setQuery(event.target.value)} />
          <div className="pos-classes__choices">
            {matching.map(({ value, label }) => <label key={value}>
              <input type="checkbox" disabled={saving} checked={selected.includes(value)}
                onChange={event => setSelected(event.target.checked ? [...selected, value] : selected.filter(id => id !== value))} />
              {label}</label>)}
            {!matching.length && <small>{t('pos.noItemsFound')}</small>}
          </div>
        </> : <label>{typeLabel}<TextField maxLength={150} value={remark} disabled={saving}
          onChange={event => setRemark(event.target.value)} /></label>}
        {priceInput}
        <Button variant="secondary" disabled={saving || (isItem && !selected.length)} onClick={add}>
          <IconPlus />{t('pos.addClassOption')}{isItem && ' (' + selected.length + ')'}</Button>
      </div>}
      {isItem && loading && !draft.options.length && !items.length &&
        <span className="pos-class-loading__bar" role="status" aria-label={t('pos.loadingItems')} />}
      {isItem && !loading && (failed
        ? <ItemClassNotice>{t('pos.classItemsFailed')} <Button variant="secondary" onClick={() => setRetry(retry + 1)}>{t('pos.retry')}</Button></ItemClassNotice>
        : !items.length && !viewing && <p>{t('pos.noSelectableItems')}</p>)}
      {!draft.options.length && (!isItem || (!loading && (items.length > 0 || viewing))) && <p>{t('pos.noClassOptions')}</p>}
      {!viewing && !!draft.options.length && <div className="pos-classes__columns" aria-hidden="true">
        <span>{typeLabel}</span><span>{t('pos.classPrice')}</span><span>{t('pos.status')}</span>
      </div>}
      {draft.options.map((row, index) => {
        const source = choices.find(choice => choice.value === row.source)
        const fallback = row.source ? t('pos.classUnavailable', { id: row.source }) : t('pos.pickClassItem')
        const label = typeLabel + ' ' + (index + 1)
        return <div className="pos-classes__option" key={row.key} {...(viewing ? {} : reorder.rowProps(index))}>
          {!viewing && reorder.handle(index, isItem ? source?.label ?? label : row.source.trim() || label)}
          <div><span className="pos-classes__label">{typeLabel}</span>
            {isItem && loading && !source ? <span className="pos-class-loading__bar" aria-hidden="true" />
              : viewing ? <strong>{isItem ? source?.label ?? fallback : row.source}</strong>
              : isItem ? <SelectField id={'class-source-' + row.key} label={label} disabled={saving || loading || failed}
                value={row.source} onChange={value => change(row.key, { source: value })}
                options={source ? choices : [{ value: row.source, label: fallback, disabled: true }, ...choices]}
                picker={{ searchLabel: t('pos.searchItems'), clearLabel: t('pos.classClear'), emptyLabel: t('pos.noItemsFound'),
                  expandLabel: t('pos.expand'), collapseLabel: t('pos.collapse') }} />
                : <TextField aria-label={label} maxLength={150} required disabled={saving} value={row.source}
                  onChange={event => change(row.key, { source: event.target.value })} />}
          </div>
          <label className="pos-classes__price"><span className="pos-classes__label">{t('pos.classPrice')}</span>{viewing ? <strong>{row.amount}</strong>
            : <TextField required inputMode="decimal" disabled={saving} value={row.amount}
              onChange={event => change(row.key, { amount: event.target.value })} />}</label>
          {viewing && <div><span>{t('pos.classOrder')}</span><strong>{detail?.options[index].displayOrder}</strong></div>}
          <div><span className="pos-classes__label">{t('pos.status')}</span>{viewing ? <strong>{statusLabel(row.status)}</strong>
            : <label className="pos-classes__status">
              <span>{statusLabel(row.status)}</span>
              <button type="button" role="switch" aria-label={t('pos.nameActive', { name: label })} aria-checked={row.status === 'ACTIVE'}
                className="pos-class-switch" disabled={saving}
                onClick={() => change(row.key, { status: row.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' })} />
            </label>}</div>
          {!viewing && <Button size="icon" variant="ghost" aria-label={t('pos.removeClassOption', { number: index + 1 })}
            className="pos-classes__delete" title={t('pos.removeClassOption', { number: index + 1 })}
            disabled={saving} onClick={() => setDraft({ ...draft, options: draft.options.filter(other => other.key !== row.key) })}>
            <IconTrash /></Button>}
        </div>
      })}
    </div>
    {!viewing && <footer>
      {error ? <ItemClassNotice>{t(error)}</ItemClassNotice> : dirty && <small>{t('pos.unsavedClass')}</small>}
      <Button variant="secondary" disabled={saving} onClick={onClose}>{t('pos.cancel')}</Button>
      <Button type="submit" disabled={saving}>{t(write.current ? 'pos.saving' : 'pos.saveClass')}</Button>
    </footer>}
  </form>
}
