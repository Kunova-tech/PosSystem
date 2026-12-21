import { useState } from 'react'
import type { PosCatalogContext } from '../services/posCatalogService'
import { AssignmentPreview } from './AssignmentPreview'
import { useTranslation } from 'react-i18next'
import { useRowReorder } from '../hooks/useRowReorder'
import { IconChevronDown, IconEye, IconFolder, IconTrash } from '@/components/icons/Icons'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { IconButton } from '@/components/ui/IconButton'
import { SelectField } from '@/components/ui/SelectField'
import { TextField } from '@/components/ui/TextField'
import { addAssignment, setChooserMain, type AssignmentDraft, type ItemDraft } from '../services/itemForm'
import type { ItemClass } from '../services/itemClassService'
import type { ItemResponse, ProductMode } from '../services/itemService'
import './ItemClassAssignments.css'

export const productLabels = { ITEM: 'pos.item', CHOOSER: 'pos.chooser', COMBO: 'pos.combo' }
const pricingLabels = { ADDITIONAL_PRICE: 'pos.extraPriceMode', INCLUDED: 'pos.includedMode', ITEM_PRICE: 'pos.itemPriceMode' }
const hints = { ITEM: 'pos.itemModeHint', CHOOSER: 'pos.chooserModeHint', COMBO: 'pos.comboModeHint' }

type ClassLookup = {
  classes: Map<number, ItemClass>
  loading: boolean
  failed: boolean
  retry: () => void
}

type EditorProps = ClassLookup & {
  catalog: PosCatalogContext
  items: ItemResponse[]
  draft: ItemDraft
  disabled: boolean
  onChange: (patch: Partial<ItemDraft>) => void
}

function ClassState({ loading, failed, retry }: ClassLookup) {
  const { t } = useTranslation()
  if (loading) return <p role="status">{t('pos.loadingClasses')}</p>
  if (failed) return <p role="alert">{t('pos.classLoadFailed')} <Button variant="secondary" onClick={retry}>{t('pos.retry')}</Button></p>
  return null
}

export function ItemClassAssignments({ draft, catalog, items, disabled, onChange, ...lookup }: EditorProps) {
  const { t } = useTranslation()
  const { classes, loading, failed } = lookup
  const rows = draft.classAssignments
  const [expanded, setExpanded] = useState<number | null>(rows[0]?.classId ?? null)
  const [replacement, setReplacement] = useState<number | null>(null)
  const [preview, setPreview] = useState(false)
  const [partialCount, setPartialCount] = useState<{ id: number; field: 'minSelection' | 'maxSelection'; text: string } | null>(null)
  const reorder = useRowReorder(rows, disabled || loading || failed, classAssignments => onChange({ classAssignments }))
  const assigned = new Set(rows.map(row => row.classId))
  const available = [...classes.values()].filter(group => group.status === 'ACTIVE' && !assigned.has(group.id))
  const source = rows.find(row => row.pricingMode === 'ITEM_PRICE')

  const chooser = draft.productMode === 'CHOOSER'
  const roleDisabled = disabled || failed || loading
  const candidates = rows.flatMap(row => {
    const group = classes.get(row.classId)
    return group?.classType === 'ITEM' && group.status === 'ACTIVE' && row !== source ? [group] : []
  })
  const target = candidates.find(group => group.id === replacement)

  function makeMain(group: ItemClass) {
    onChange({ classAssignments: setChooserMain(draft, group) })
    setExpanded(group.id)
    setReplacement(null)
  }

  function patch(id: number, change: Partial<AssignmentDraft>) {
    onChange({ classAssignments: rows.map(row => row.classId === id ? { ...row, ...change } : row) })
  }

  return <section className="pos-assignments" aria-labelledby="assigned-classes-title">
    <div className="pos-assignments__mode">
      <div className="pos-items__field">
        <label htmlFor="item-product-mode">{t('pos.productMode')}</label>
        <SelectField id="item-product-mode" label={t('pos.productMode')} disabled={disabled || preview}
          value={draft.productMode} onChange={mode => onChange({ productMode: mode as ProductMode })}
          options={Object.entries(productLabels).map(([value, key]) => ({ value, label: t(key) }))} />
      </div>
      <p>{t(hints[draft.productMode])}</p>
    </div>
    <header>
      <h3 id="assigned-classes-title">{t('pos.assignedClasses')} <span className="pos-class-count">{rows.length}</span></h3>
      {!!rows.length && <Button variant="secondary" disabled={disabled || loading || failed}
        onClick={() => setPreview(!preview)}><IconEye />{t(preview ? 'pos.editAssignments' : 'pos.orderPreview')}</Button>}
      {!preview && <div onKeyDown={event => {
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault()
      }}>
        <SelectField id="add-item-class" label={t('pos.addAssignment')} value=""
          disabled={disabled || loading || failed || !available.length}
          options={[{ value: '', label: t('pos.addAssignment'), disabled: true }, ...available.map(group => ({
            value: String(group.id), label: group.code + ' · ' + group.name + ' · ' + t(group.classType === 'ITEM' ? 'pos.item' : 'pos.classRemark'),
          }))]}
          picker={{ searchLabel: t('pos.searchClasses'), clearLabel: t('pos.classClear'), emptyLabel: t('pos.noMatchingClasses'),
            expandLabel: t('pos.expand'), collapseLabel: t('pos.collapse'), popupWidth: 360 }}
          onChange={value => {
            const group = classes.get(Number(value))
            if (group) {
              setExpanded(group.id)
              onChange({ classAssignments: addAssignment(draft, group) })
            }
          }} />
      </div>}
    </header>
    <ClassState {...lookup} />
    {!loading && !failed && !rows.length && <p>{t(available.length ? 'pos.noAssignments' : 'pos.noActiveClasses')}</p>}
    {chooser && !source && !!rows.length && !preview && <p role="status">{t('pos.chooserRule')}</p>}
    {!chooser && source && <p role="alert">{t('pos.itemPriceOnlyChooser')}</p>}
    {preview ? <AssignmentPreview classes={classes} draft={draft} catalog={catalog} items={items} /> : rows.map((row, index) => {
      const group = classes.get(row.classId)
      const name = group?.name ?? '#' + row.classId
      const fixed = row.pricingMode === 'ITEM_PRICE'
      const showRole = chooser && group?.classType === 'ITEM'
      const main = chooser && fixed
      const open = expanded === row.classId
      const min = Number(row.minSelection)
      const max = Number(row.maxSelection)
      const single = /^0*1$/.test(row.maxSelection) && /^0*[01]$/.test(row.minSelection)
      const hideMinimum = /^0+$/.test(row.minSelection)
      const locked = disabled || fixed
      const change = (values: Partial<AssignmentDraft>) => patch(row.classId, values)
      const counts = [
        ['minSelection', 'pos.minSelection', min, 1, max],
        ['maxSelection', 'pos.maxSelection', max, Math.max(2, min), 2147483647],
      ] as const

      return <div className="pos-assignments__row" data-open={open} key={row.classId} {...reorder.rowProps(index)}>
        <div className="pos-assignments__summary">
          {reorder.handle(index, name)}
          <button type="button" className="pos-assignments__expand" aria-expanded={open}
            aria-controls={'assignment-' + row.classId} onClick={() => setExpanded(open ? null : row.classId)}>
            <span className="pos-class-symbol" data-type={group?.classType} aria-hidden="true">
              {group?.classType === 'REMARK' ? 'Aa' : <IconFolder />}
            </span>
            <span className="pos-assignments__name">
              <span className="pos-assignments__title"><strong>{name}</strong>
                {main && <span className="pos-assignments__badge" data-required="true">{t('pos.chooserMain')}</span>}
                {main && <span className="pos-assignments__badge" data-required="true">{t('pos.assignmentRequired')}</span>}
              </span>
              <small>{group && <span>{group.code} · {t(group.classType === 'ITEM' ? 'pos.item' : 'pos.classRemark')}</span>}
                {group?.status === 'INACTIVE' && <span>{t('pos.inactive')}</span>}
                {!open && <span>{row.minSelection || '–'}–{row.maxSelection || '–'} · {t(pricingLabels[row.pricingMode])}</span>}</small>
            </span>
            <IconChevronDown />
          </button>
          {!main && <label className="pos-assignments__required">
            {t(min > 0 ? 'pos.assignmentRequired' : 'pos.assignmentOptional')}
            <button type="button" role="switch" className="pos-assignments__switch"
              aria-label={name + ' · ' + t('pos.assignmentRequired')} aria-checked={min > 0} disabled={locked}
              onClick={() => change({ minSelection: min > 0 ? '0' : '1' })} />
          </label>}
          <IconButton variant="ghost" disabled={disabled} label={t('pos.removeAssignment', { name })}
            onClick={() => onChange({ classAssignments: rows.filter(other => other.classId !== row.classId) })}><IconTrash /></IconButton>
        </div>
        <div id={'assignment-' + row.classId} className="pos-assignments__rules" hidden={!open}
          data-limits={single ? 'none' : hideMinimum ? 'max' : 'both'}>
          {showRole && <div className="pos-assignments__role">
            <div className="pos-assignments__segments" role="group" aria-label={t('pos.chooserRole')}>
              <button type="button" aria-pressed={main} disabled={roleDisabled || (!main && group.status !== 'ACTIVE')}
                onClick={() => {
                  if (main) return
                  if (source) setReplacement(group.id)
                  else makeMain(group)
                }}>{t('pos.chooserMain')}</button>
              <button type="button" aria-pressed={!main} disabled={roleDisabled || (main && !candidates.length)}
                onClick={() => { if (main && candidates.length) setReplacement(candidates[0].id) }}>
                {t('pos.chooserExtra')}
              </button>
            </div>
            {main && <span className="pos-assignments__fixed">
              {t('pos.singleSelection')} · {t('pos.itemPriceMode')}
            </span>}
          </div>}
          {!main && <>
            <div className="pos-assignments__line">
              <span>{t('pos.selectionType')}</span>
              <div className="pos-assignments__segments">
                <button type="button" disabled={locked} aria-pressed={single}
                  onClick={() => change({ minSelection: min > 0 ? '1' : '0', maxSelection: '1' })}>{t('pos.singleSelection')}</button>
                <button type="button" disabled={locked} aria-pressed={!single}
                  onClick={() => change({ maxSelection: String(Math.max(2, min || 0, max || 0)) })}>{t('pos.multipleSelection')}</button>
              </div>
            </div>
            {counts.map(([field, key, count, lower, upper]) => <div className="pos-assignments__line pos-assignments__quantity" key={field}
              hidden={single || (field === 'minSelection' && hideMinimum)}>
              <span>{t(key)}</span>
              <div className="pos-assignments__step">
                <button type="button" aria-label={name + ' · ' + t(key) + ' −'} disabled={locked || !(count > lower)}
                  onClick={() => change({ [field]: String(count - 1) })}>−</button>
                <TextField inputMode="numeric" maxLength={10} aria-label={name + ' · ' + t(key)}
                  onBlur={() => setPartialCount(null)} disabled={locked}
                  value={partialCount?.id === row.classId && partialCount.field === field ? partialCount.text : row[field]}
                  onChange={event => {
                    const value = event.target.value
                    if (value && !/^[1-9]\d*$/.test(value)) return
                    // A prefix like "1" in "12" must not change the selection mode or saved limits.
                    if (Number(value) < lower) {
                      setPartialCount({ id: row.classId, field, text: value })
                      return
                    }
                    setPartialCount(null)
                    change({ [field]: value })
                  }} />
                <button type="button" aria-label={name + ' · ' + t(key) + ' +'} disabled={locked || !(count < upper)}
                  onClick={() => change({ [field]: String(count + 1) })}>+</button>
              </div>
            </div>)}
            <div className="pos-assignments__line pos-assignments__pricing">
              <span>{t('pos.pricingMode')}</span>
              <div className="pos-assignments__segments">
                {(['ADDITIONAL_PRICE', 'INCLUDED'] as const).map(mode => <button type="button" key={mode}
                  disabled={roleDisabled} aria-pressed={row.pricingMode === mode}
                  onClick={() => change({ pricingMode: mode })}>
                  {t(chooser ? mode === 'INCLUDED' ? 'pos.chooserIncluded' : 'pos.chooserCharge' : pricingLabels[mode])}
                </button>)}
              </div>
            </div>
          </>}
        </div>
      </div>
    })}
    {chooser && source && target && <ConfirmDialog open variant="info" title={t('pos.replaceMain')}
      description={<div className="pos-assignments__replacement">
        {candidates.length > 1 && <SelectField id="chooser-replacement" label={t('pos.chooserMain')}
          value={String(target.id)} onChange={value => setReplacement(Number(value))}
          options={candidates.map(group => ({ value: String(group.id), label: group.code + ' · ' + group.name }))} />}
        {t('pos.replaceMainDetails', { previous: classes.get(source.classId)?.name ?? '#' + source.classId, next: target.name })}
      </div>}
      confirmLabel={t('pos.confirmMain')} confirmDisabled={roleDisabled}
      onCancel={() => setReplacement(null)} onConfirm={() => makeMain(target)} />}
  </section>
}

export function AssignmentDetails({ item, ...lookup }: ClassLookup & { item: ItemResponse }) {
  const { t } = useTranslation()
  if (!item.classAssignments.length) return null
  return <section className="pos-details__prices">
    <h3>{t('pos.assignedClasses')}</h3>
    <ClassState {...lookup} />
    <div className="pos-details__price-scroll"><table>
      <thead><tr><th>{t('pos.className')}</th><th>{t('pos.minSelection')}</th><th>{t('pos.maxSelection')}</th>
        <th>{t('pos.classOrder')}</th><th>{t('pos.pricingMode')}</th></tr></thead>
      <tbody>{item.classAssignments.map(row => <tr key={row.classId}>
        <td>{lookup.classes.get(row.classId)?.name ?? '#' + row.classId}</td>
        <td>{row.minSelection}</td><td>{row.maxSelection}</td><td>{row.displayOrder}</td><td>{t(pricingLabels[row.pricingMode])}</td>
      </tr>)}</tbody>
    </table></div>
  </section>
}
