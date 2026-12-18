import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { IconPlus, IconTrash } from '@/components/icons/Icons'
import { Button } from '@/components/ui/Button'
import { SelectField } from '@/components/ui/SelectField'
import { TextField } from '@/components/ui/TextField'
import { ApiError } from '@/services/httpClient'
import type { PosCatalogContext } from '../services/posCatalogService'
import { buildClassRequest, classToDraft, type OptionDraft } from '../services/itemClassForm'
import { fetchSelectableItems, saveItemClass, type ClassDetail, type SelectableItem } from '../services/itemClassService'
import { PosDetailsDialog } from './PosDetailsDialog'
import { useRowReorder } from '../hooks/useRowReorder'

type Props = {
  catalog: PosCatalogContext
  detail?: ClassDetail
  viewing: boolean
  onClose: () => void
  onSaved: (row: ClassDetail) => void
}

export function ItemClassDialog({ catalog, detail, viewing, onClose, onSaved }: Props) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(() => classToDraft(detail))
  const [items, setItems] = useState<SelectableItem[]>([])
  const [loading, setLoading] = useState(draft.classType === 'ITEM')
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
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

  function add() {
    const row: OptionDraft = { key: 'new-' + next.current++, id: null, source: '', amount: '0.00', status: 'ACTIVE' }
    setDraft({ ...draft, options: [...draft.options, row] })
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (write.current || viewing) return
    let body
    try { body = buildClassRequest(draft) }
    catch (e) { setError(e instanceof Error ? e.message : 'pos.invalidClass'); return }
    const controller = new AbortController()
    write.current = controller
    setSaving(true)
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
      if (!controller.signal.aborted) setSaving(false)
    }
  }

  const choices = items.map(item => ({ value: String(item.id), label: item.code + ' · ' + item.name }))
  const close = () => { if (!write.current) onClose() }
  const fields = viewing ? [
    { label: t('pos.classCode'), value: draft.code }, { label: t('pos.className'), value: draft.name },
    { label: t('pos.classType'), value: typeLabel }, { label: t('pos.status'), value: statusLabel(draft.status) },
    { label: t('pos.description'), value: draft.description, wide: true },
  ] : []

  return <PosDetailsDialog className="pos-classes__dialog" onClose={close} fields={fields}
    title={t(viewing ? 'pos.viewClass' : detail ? 'pos.editClass' : 'pos.addClass')}
    footer={viewing ? undefined : <>
      {error && <span role="alert">{t(error)}</span>}
      <Button variant="secondary" disabled={saving} onClick={close}>{t('pos.cancel')}</Button>
      <Button form="class-form" type="submit" disabled={saving}>{t(saving ? 'pos.saving' : 'pos.saveClass')}</Button>
    </>}>
    <form id="class-form" onSubmit={submit} onKeyDown={event => {
      if (event.key === 'Enter' && event.target instanceof HTMLInputElement && event.target.closest('.ui-picker')) {
        event.preventDefault()
      }
    }}>
      {!viewing && <div className="pos-classes__info">
        <label>{t('pos.classCode')}<TextField required maxLength={50} disabled={saving} value={draft.code}
          onChange={event => setDraft({ ...draft, code: event.target.value })} /></label>
        <label>{t('pos.className')}<TextField required maxLength={150} disabled={saving} value={draft.name}
          onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        <div><span>{t('pos.classType')}</span>
          <SelectField id="class-type" label={t('pos.classType')} value={draft.classType}
            disabled={saving || !!detail?.options.length || !!draft.options.length}
            options={[{ value: 'ITEM', label: t('pos.item') }, { value: 'REMARK', label: t('pos.classRemark') }]}
            onChange={value => setDraft({ ...draft, classType: value === 'ITEM' ? 'ITEM' : 'REMARK' })} />
        </div>
        <label>{t('pos.description')}<TextField maxLength={255} disabled={saving} value={draft.description}
          onChange={event => setDraft({ ...draft, description: event.target.value })} /></label>
      </div>}
      <div className="pos-classes__heading">
        <strong>{t('pos.classOptions')} ({draft.options.length})</strong>
        {!viewing && <Button variant="secondary" disabled={saving || (isItem && (loading || failed || !items.length))} onClick={add}>
          <IconPlus />{t('pos.addClassOption')}</Button>}
      </div>
      {isItem && (loading ? <p role="status">{t('pos.loadingItems')}</p> : failed
        ? <p role="alert">{t('pos.classItemsFailed')} <Button variant="secondary" onClick={() => setRetry(retry + 1)}>{t('pos.retry')}</Button></p>
        : !items.length && !viewing && <p>{t('pos.noSelectableItems')}</p>)}
      {!draft.options.length && (!isItem || items.length > 0 || viewing) && <p>{t('pos.noClassOptions')}</p>}
      {draft.options.map((row, index) => {
        const source = choices.find(choice => choice.value === row.source)
        const fallback = row.source ? t('pos.classUnavailable', { id: row.source }) : t('pos.pickClassItem')
        const label = typeLabel + ' ' + (index + 1)
        return <div className="pos-classes__option" key={row.key} {...(viewing ? {} : reorder.rowProps(index))}>
          {!viewing && reorder.handle(index, isItem ? source?.label ?? label : row.source.trim() || label)}
          <div><span>{typeLabel}</span>
            {viewing ? <strong>{isItem ? source?.label ?? fallback : row.source}</strong>
              : isItem ? <SelectField id={'class-source-' + row.key} label={label} disabled={saving || loading || failed}
                value={row.source} onChange={value => change(row.key, { source: value })}
                options={source ? choices : [{ value: row.source, label: fallback, disabled: true }, ...choices]}
                picker={{ searchLabel: t('pos.searchItems'), clearLabel: t('pos.classClear'), emptyLabel: t('pos.noItemsFound'),
                  expandLabel: t('pos.expand'), collapseLabel: t('pos.collapse') }} />
                : <TextField aria-label={label} maxLength={150} required disabled={saving} value={row.source}
                  onChange={event => change(row.key, { source: event.target.value })} />}
          </div>
          <label>{t('pos.classPrice')}{viewing ? <strong>{row.amount}</strong>
            : <TextField required inputMode="decimal" disabled={saving} value={row.amount}
              onChange={event => change(row.key, { amount: event.target.value })} />}</label>
          {viewing && <div><span>{t('pos.classOrder')}</span><strong>{detail?.options[index].displayOrder}</strong></div>}
          <div><span>{t('pos.status')}</span>{viewing ? <strong>{statusLabel(row.status)}</strong>
            : <button type="button" role="switch" aria-label={t('pos.nameActive', { name: label })} aria-checked={row.status === 'ACTIVE'}
              className={'pos-categories__status pos-categories__status--' + row.status.toLowerCase()} disabled={saving}
              onClick={() => change(row.key, { status: row.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' })}>
              {statusLabel(row.status)}</button>}</div>
          {!viewing && <Button size="icon" variant="ghost" aria-label={t('pos.removeClassOption', { number: index + 1 })}
            disabled={saving} onClick={() => setDraft({ ...draft, options: draft.options.filter(other => other.key !== row.key) })}>
            <IconTrash /></Button>}
        </div>
      })}
    </form>
  </PosDetailsDialog>
}
