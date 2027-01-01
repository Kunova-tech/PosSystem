import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { IconPencil, IconPlus, IconRefresh, IconTrash } from '@/components/icons/Icons'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { TextField } from '@/components/ui/TextField'
import { PaymentMethodIcon } from '../components/PaymentSuccessDialog'
import { PosDirectoryState } from '../components/PosDirectoryState'
import { usePosCatalog } from '../hooks/usePosCatalog'
import { useRowReorder } from '../hooks/useRowReorder'
import { autoFill } from '../services/paymentDraft'
import { pendingPayment } from '../services/paymentSubmission'
import { changePaymentMethods, fetchPaymentMethods, methodChangeError, type MethodChange, type PaymentMethod } from '../services/paymentService'
import { posOwnerKey, type PosCatalogContext } from '../services/posCatalogService'
import './CategoriesPage.css'
import './PosDirectory.css'
import './PaymentMethodsPage.css'

type Kind = PaymentMethod['methodType']
type Draft = { id?: number; name: string; methodType: Kind }
const types = ['CASH', 'CARD', 'QR', 'OTHER'] as const

export function PaymentMethodsPage() {
  const { catalog, loading, error, retry } = usePosCatalog()
  const { t } = useTranslation()
  if (loading) return <PosDirectoryState message={t('pos.loadingPosCatalog')} />
  if (error) return <PosDirectoryState message={t('pos.couldNotLoadPosCatalog')} error onRetry={retry} />
  if (!catalog) return <p>{t('pos.selectCompanyOrGroup')}</p>
  return <MethodDirectory key={posOwnerKey(catalog) + ':' + catalog.catalogId} catalog={catalog} />
}

function MethodDirectory({ catalog }: { catalog: PosCatalogContext }) {
  const { t } = useTranslation()
  const [rows, setRows] = useState<PaymentMethod[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [revision, reload] = useState(0)
  const [draft, edit] = useState<Draft>()
  const [remove, setRemove] = useState<PaymentMethod>()
  const [selected, select] = useState<number>()
  const [busy, setBusy] = useState(false)
  const writing = useRef(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [pending, setPending] = useState<number[] | null>([])
  const active = rows.filter(row => row.active)
  const preview = active.find(row => row.id === selected) ?? active[0]
  const needsRefresh = error === 'pos.pmUnconfirmed' || error === 'pos.pmConflict'
  const locked = busy || !!draft || !!remove || needsRefresh
  const duplicate = draft && rows.some(row => row.id !== draft.id && row.name.trim().toLowerCase() === draft.name.trim().toLowerCase())

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setStatus('loading')
    void fetchPaymentMethods(catalog, signal, false).then(result => {
      if (!signal.aborted) { setRows(result); setError(''); setStatus('ready') }
    }).catch(() => { if (!signal.aborted) setStatus('error') })
    function checkPending() {
      try { setPending(pendingPayment(catalog)?.request.tenders.map(part => part.paymentMethodId) ?? []) }
      catch { setPending(null) }
    }
    checkPending()
    window.addEventListener('storage', checkPending)
    return () => { controller.abort(); window.removeEventListener('storage', checkPending) }
  }, [catalog, revision])

  function reset(next?: Draft) {
    edit(next)
    if (!needsRefresh) setError('')
    setSaved(false)
  }

  async function change(action: MethodChange) {
    if (writing.current || needsRefresh) return
    writing.current = true
    setBusy(true)
    setError('')
    setSaved(false)
    try {
      const result = await changePaymentMethods(catalog, rows, action, AbortSignal.timeout(20000))
      setRows(result)
      if (action.action === 'save') select(action.id ?? result.at(-1)?.id)
      edit(undefined)
      setSaved(true)
    } catch (e) {
      setError(methodChangeError(e))
    } finally {
      writing.current = false
      setBusy(false)
      setRemove(undefined)
    }
  }

  const order = (next: PaymentMethod[]) => void change({ action: 'order', orderedIds: next.map(row => row.id) })
  const reorder = useRowReorder(rows, locked, order)
  function move(index: number, step: number) {
    const next = [...rows]
    next.splice(index + step, 0, ...next.splice(index, 1))
    order(next)
  }

  const refresh = () => { setSaved(false); setStatus('loading'); reload(n => n + 1) }
  if (status !== 'ready') return <PosDirectoryState message={t(status === 'error' ? 'pos.payFailed' : 'pos.payLoading')}
    error={status === 'error'} onRetry={status === 'error' ? refresh : undefined} />

  const type = draft?.methodType ?? preview?.methodType
  const automatic = type && autoFill({ methodType: type })
  const missing = draft?.id && !rows.some(row => row.id === draft.id)
  const canSave = draft?.name.trim() && !duplicate && !missing && !needsRefresh && pending !== null && (!draft.id || !pending.includes(draft.id))
  return <main className="pos-categories pm-page">
    <section className="pos-categories__panel">
      <div className="pm-head">
        <h1>{t('pos.pmTitle')}</h1><small>{active.length} / {rows.length} {t('pos.active')}</small>
        <Button size="icon" variant="ghost" disabled={locked && !needsRefresh} aria-label={t('pos.pmRefresh')} onClick={refresh}><IconRefresh /></Button>
        <Button disabled={locked || !pending} onClick={() => reset({ name: '', methodType: 'QR' })}>
          <IconPlus />{t('pos.pmAdd')}
        </Button>
      </div>
      <div className="pm-layout">
        <div className="pm-list" aria-busy={busy}>
          {rows.map((row, i) => {
            const last = row.active && active.length === 1
            const blocked = !pending || pending.includes(row.id)
            return <div key={row.id} className="pm-row" data-selected={draft?.id === row.id} {...reorder.rowProps(i)}>
              {reorder.handle(i, row.name)}
              <div className="pm-move">{[-1, 1].map(step => <button type="button" key={step}
                disabled={locked || i + step < 0 || i + step >= rows.length} onClick={() => move(i, step)}
                aria-label={t(step < 0 ? 'pos.pmUp' : 'pos.pmDown', { name: row.name })}>{step < 0 ? '↑' : '↓'}</button>)}</div>
              <span className="pm-symbol" data-kind={row.methodType}><PaymentMethodIcon type={row.methodType} /></span>
              <div className="pm-name"><b>{row.name}</b><small>{t('pos.pm' + row.methodType)}
                {blocked ? ' · ' + t('pos.pmPending') : last ? ' · ' + t('pos.pmLast') : ''}</small></div>
              <button type="button" className="pm-toggle" role="switch" aria-checked={row.active} aria-label={row.name}
                disabled={locked || blocked || last} onClick={() => void change({ action: 'toggle', id: row.id })}>
                <span>{t(row.active ? 'pos.active' : 'pos.inactive')}</span><i />
              </button>
              <Button variant="ghost" size="icon" disabled={locked || blocked} aria-label={t('pos.pmEdit') + ' ' + row.name}
                onClick={() => reset(row)}><IconPencil /></Button>
              {!row.active && <Button variant="ghost" size="icon" disabled={locked || blocked} aria-label={t('pos.deleteTable') + ' ' + row.name}
                onClick={() => setRemove(row)}><IconTrash /></Button>}
            </div>
          })}
          {!rows.length && <p>{t('pos.payEmpty')}</p>}
          {error && !draft && <p role="alert">{t(error)}</p>}
          <div role="status">{busy ? t('pos.saving') : saved ? t('pos.pmSaved') : ''}</div>
        </div>
        <form className="pm-side" onSubmit={event => {
          event.preventDefault()
          if (draft && canSave) void change({ action: 'save', id: draft.id, name: draft.name, methodType: draft.methodType })
        }}>
          {draft ? <>
            <h2>{t(draft.id ? 'pos.pmEdit' : 'pos.pmAdd')}</h2>
            <label htmlFor="method-name">{t('pos.pmName')}</label>
            <TextField id="method-name" autoFocus required maxLength={100} autoComplete="off" placeholder="Touch ’n Go"
              disabled={busy || needsRefresh} value={draft.name} onChange={event => reset({ ...draft, name: event.target.value })} />
            {(duplicate || missing || error) && <div role="alert">
              {t(error || (missing ? 'pos.pmRemoved' : 'pos.pmDuplicate'))}
            </div>}
            <fieldset disabled={busy || needsRefresh}><legend>{t('pos.pmType')}</legend>
              <div className="pm-types">{types.map(kind => <label key={kind}>
                <input type="radio" name="method-type" checked={draft.methodType === kind}
                  onChange={() => reset({ ...draft, methodType: kind })} />
                <PaymentMethodIcon type={kind} />{t('pos.pm' + kind)}
              </label>)}</div>
            </fieldset>
          </> : <>
            <h2>{t('pos.pmPreview')}</h2>
            <div className="pm-tiles">{active.map(row => <button type="button" key={row.id} aria-pressed={row.id === preview?.id}
              onClick={() => select(row.id)}><PaymentMethodIcon type={row.methodType} />{row.name}</button>)}</div>
          </>}
          {type && <dl>
            <div><dt>{t('pos.payAmount')}</dt><dd>{t(automatic ? 'pos.pmAuto' : 'pos.pmManual')}</dd></div>
            <div><dt>{t('pos.pmPad')}</dt><dd>{t(automatic ? 'pos.pmTap' : 'pos.pmOpen')}</dd></div>
            <div><dt>{t('pos.pmQuick')}</dt><dd>{t(type === 'CASH' ? 'pos.pmYes' : 'pos.pmNo')}</dd></div>
          </dl>}
          <small>{t('pos.pmNotice')}</small>
          {draft && <div className="pm-actions">
            <Button variant="secondary" disabled={busy} onClick={() => reset()}>{t('pos.cancel')}</Button>
            {needsRefresh ? <Button type="button" onClick={refresh}>{t('pos.pmRefresh')}</Button>
              : <Button type="submit" disabled={!canSave || busy}>{t(busy ? 'pos.saving' : draft.id ? 'pos.pmSave' : 'pos.pmEnable')}</Button>}
          </div>}
        </form>
      </div>
    </section>
    {remove && <ConfirmDialog open variant="deletion" title={t('pos.pmDelete')} description={remove.name}
      cancelLabel={t('pos.cancel')} confirmLabel={t('pos.deleteTable')} onCancel={() => setRemove(undefined)}
      onConfirm={() => change({ action: 'delete', id: remove.id })} />}
  </main>
}
