import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { fetchPreviewClasses, type ClassDetail, type ItemClass } from '../services/itemClassService'
import { buildAssignments, ItemFormError, type ItemDraft } from '../services/itemForm'
import type { ItemResponse } from '../services/itemService'
import type { PosCatalogContext } from '../services/posCatalogService'
import { previewOptions, previewTotal, type PreviewSelection } from '../services/assignmentPreview'

type PreviewProps = {
  catalog: PosCatalogContext
  items: ItemResponse[]
  draft: ItemDraft
  classes: Map<number, ItemClass>
}

export function AssignmentPreview({ catalog, items, draft, classes }: PreviewProps) {
  const { t } = useTranslation()
  const [details, setDetails] = useState<ClassDetail[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [selected, setSelected] = useState<PreviewSelection>({})
  const classIds = draft.classAssignments.map(row => row.classId).join(',')

  useEffect(() => {
    const controller = new AbortController()
    setFailed(false)
    setDetails(null)
    // Skip mounts already cleaned up by StrictMode before starting network work.
    queueMicrotask(async () => {
      if (controller.signal.aborted) return
      try {
        const ids = classIds ? classIds.split(',').map(Number) : []
        const result = await fetchPreviewClasses(catalog, ids, controller.signal)
        if (!controller.signal.aborted) setDetails(result)
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    })
    return () => controller.abort()
  }, [catalog, classIds, retry])

  if (failed) return <p role="alert">{t('pos.classLoadFailed')} <Button variant="secondary"
    onClick={() => setRetry(value => value + 1)}>{t('pos.retry')}</Button></p>
  // A saved draft can replace the assignments one render before the previous effect is cleaned up.
  if (!details || details.length !== draft.classAssignments.length ||
    details.some((group, index) => group.catalogId !== (catalog.classCatalogId ?? catalog.catalogId) || group.id !== draft.classAssignments[index].classId)) {
    return <p role="status">{t('pos.loadingClasses')}</p>
  }

  let assignments
  try {
    assignments = buildAssignments(draft, classes)
  } catch (error) {
    if (error instanceof ItemFormError) return <p role="alert">{t(error.message, error.values)}</p>
    throw error
  }
  const byId = new Map(items.map(item => [item.id, item]))
  const groups = assignments.map((row, index) => ({
    ...row, name: details[index].name, options: previewOptions(details[index], row, byId),
  }))
  const total = previewTotal(draft, groups, selected)

  return <div className="pos-assignments__preview">
    {groups.map(group => {
      const { classId, minSelection, maxSelection, options } = group
      const ids = selected[classId] ?? []
      return <div className="pos-assignments__rules" key={classId}>
        <div className="pos-assignments__line">
          <strong>{group.name}</strong>
          <span>{minSelection}–{maxSelection} · {t('pos.previewSelect', { count: ids.length })}</span>
        </div>
        {!options.length || options.length < minSelection ? <p>{t('pos.previewUnavailable')}</p> : null}
        <div className="pos-assignments__segments">
          {options.map(option => {
            const active = ids.includes(option.id)
            return <button type="button" key={option.id} aria-pressed={active}
              disabled={!active && maxSelection > 1 && ids.length >= maxSelection}
              onClick={() => setSelected({ ...selected, [classId]: active ? ids.filter(id => id !== option.id)
                : maxSelection === 1 ? [option.id] : [...ids, option.id] })}>
              {active && '✓ '}{option.label}
              {(option.cents > 0 || group.pricingMode === 'ITEM_PRICE') &&
                (group.pricingMode === 'ITEM_PRICE' ? ' RM ' : ' +RM ') + (option.cents / 100).toFixed(2)}
            </button>
          })}
        </div>
      </div>
    })}
    <div className="pos-assignments__line" aria-live="polite">
      {t('pos.previewTotal')} <strong>{typeof total === 'number' ? 'RM ' + total.toFixed(2) : t(total)}</strong>
    </div>
  </div>
}
