import { useTranslation } from 'react-i18next'
import { useRowReorder } from '../hooks/useRowReorder'
import { IconTrash } from '@/components/icons/Icons'
import { Button } from '@/components/ui/Button'
import { IconButton } from '@/components/ui/IconButton'
import { SelectField } from '@/components/ui/SelectField'
import { TextField } from '@/components/ui/TextField'
import { addAssignment, type AssignmentDraft, type ItemDraft } from '../services/itemForm'
import type { ItemClass } from '../services/itemClassService'
import type { ItemResponse, PricingMode, ProductMode } from '../services/itemService'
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

export function ItemClassAssignments({ draft, disabled, onChange, ...lookup }: EditorProps) {
  const { t } = useTranslation()
  const { classes, loading, failed } = lookup
  const rows = draft.classAssignments
  const reorder = useRowReorder(rows, disabled || loading || failed, classAssignments => onChange({ classAssignments }))
  const assigned = new Set(rows.map(row => row.classId))
  const available = [...classes.values()].filter(group => group.status === 'ACTIVE' && !assigned.has(group.id))
  const source = rows.find(row => row.pricingMode === 'ITEM_PRICE')

  function patch(id: number, change: Partial<AssignmentDraft>) {
    onChange({ classAssignments: rows.map(row => row.classId === id ? { ...row, ...change } : row) })
  }

  return <section className="pos-assignments" aria-labelledby="assigned-classes-title">
    <div className="pos-assignments__mode">
      <div className="pos-items__field">
        <label htmlFor="item-product-mode">{t('pos.productMode')}</label>
        <SelectField id="item-product-mode" label={t('pos.productMode')} disabled={disabled}
          value={draft.productMode} onChange={mode => onChange({ productMode: mode as ProductMode })}
          options={Object.entries(productLabels).map(([value, key]) => ({ value, label: t(key) }))} />
      </div>
      <p>{t(hints[draft.productMode])}</p>
    </div>
    <header>
      <h3 id="assigned-classes-title">{t('pos.assignedClasses')} ({rows.length})</h3>
      <div onKeyDown={event => {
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
            if (group) onChange({ classAssignments: addAssignment(draft, group) })
          }} />
      </div>
    </header>
    <ClassState {...lookup} />
    {!loading && !failed && !rows.length && <p>{t(available.length ? 'pos.noAssignments' : 'pos.noActiveClasses')}</p>}
    {draft.productMode !== 'CHOOSER' && source && <p role="alert">{t('pos.itemPriceOnlyChooser')}</p>}
    {rows.map((row, index) => {
      const group = classes.get(row.classId)
      const name = group?.name ?? '#' + row.classId
      const fixed = row.pricingMode === 'ITEM_PRICE'
      const canUseItemPrice = draft.productMode === 'CHOOSER' && group?.classType === 'ITEM' && (!source || fixed)
      const fields = [
        ['minSelection', 'pos.minSelection'], ['maxSelection', 'pos.maxSelection'],
      ] as const
      return <div className="pos-assignments__row" key={row.classId} {...reorder.rowProps(index)}>
        {reorder.handle(index, name)}
        <div className="pos-assignments__name">
          <strong>{name}</strong>
          {group && <small>{group.code} · {t(group.classType === 'ITEM' ? 'pos.item' : 'pos.classRemark')}
            {group.status === 'INACTIVE' && ' · ' + t('pos.inactive')}</small>}
          <span>{t(Number(row.minSelection) > 0 ? 'pos.assignmentRequired' : 'pos.assignmentOptional')}</span>
        </div>
        {fields.map(([field, key]) => <label className="pos-items__field" key={field}>{t(key)}
          <TextField inputMode="numeric" maxLength={10} aria-label={name + ' · ' + t(key)}
            disabled={disabled || fixed} value={row[field]}
            onChange={event => patch(row.classId, { [field]: event.target.value })} />
        </label>)}
        <div className="pos-items__field">
          <label htmlFor={'pricing-' + row.classId}>{t('pos.pricingMode')}</label>
          <SelectField id={'pricing-' + row.classId} label={name + ' · ' + t('pos.pricingMode')}
            disabled={disabled || failed || loading} value={row.pricingMode}
            options={Object.entries(pricingLabels).map(([value, key]) => ({
              value, label: t(key), disabled: value === 'ITEM_PRICE' && !canUseItemPrice,
            }))}
            onChange={value => patch(row.classId, { pricingMode: value as PricingMode,
              ...(value === 'ITEM_PRICE' ? { minSelection: '1', maxSelection: '1' } : {}) })} />
        </div>
        <IconButton variant="ghost" disabled={disabled} label={t('pos.removeAssignment', { name })}
          onClick={() => onChange({ classAssignments: rows.filter(other => other.classId !== row.classId) })}><IconTrash /></IconButton>
      </div>
    })}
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
