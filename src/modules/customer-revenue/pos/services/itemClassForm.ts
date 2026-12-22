import { normalizeSellingPrice } from './itemForm'
import type { ClassDetail, ClassRequest, OptionRequest } from './itemClassService'
import type { ItemResponse } from './itemService'

export function itemsRequiringClass(items: ItemResponse[], classId: number) {
  return items.filter(item => item.status === 'ACTIVE'
    && item.classAssignments.some(row => row.classId === classId && row.minSelection > 0))
}

export type OptionDraft = Omit<OptionRequest, 'itemId' | 'remarkText' | 'additionalPrice' | 'displayOrder'> & {
  key: string; source: string; amount: string
}
export type ClassDraft = Omit<ClassRequest, 'options' | 'description'> & { description: string; options: OptionDraft[] }

export function classToDraft(row?: ClassDetail): ClassDraft {
  return {
    code: row?.code ?? '', name: row?.name ?? '', description: row?.description ?? '',
    classType: row?.classType ?? 'ITEM', status: row?.status ?? 'ACTIVE',
    options: row?.options.map(option => ({
      key: 'saved-' + option.id, id: option.id, source: option.remarkText ?? String(option.itemId),
      amount: option.additionalPrice.toFixed(2), status: option.status,
    })) ?? [],
  }
}

// Status switches should preserve even legacy order values until the editor is saved.
export function classStatusRequest(detail: ClassDetail, status: ClassRequest['status']): ClassRequest {
  const { code, name, classType, description } = detail
  const options = detail.options.map(({ id, itemId, remarkText, additionalPrice, displayOrder, status }) =>
    ({ id, itemId, remarkText, additionalPrice, displayOrder, status }))
  return { code, name, classType, description, status, options }
}

export function newClassOptions(draft: ClassDraft, sources: string[], price: string, firstKey: number): OptionDraft[] {
  const amount = normalizeSellingPrice(price)
  if (amount === null) throw new Error('pos.invalidClassPrice')
  const seen = new Set(draft.options.map(row => row.source.trim().toLowerCase()))
  return sources.map((value, index) => {
    const source = value.trim()
    if (!source || source.length > 150) throw new Error('pos.invalidClassOption')
    if (seen.has(source.toLowerCase())) throw new Error('pos.duplicateClassOption')
    seen.add(source.toLowerCase())
    return { key: 'new-' + (firstKey + index), id: null, source, amount, status: 'ACTIVE' }
  })
}

export function buildClassRequest(draft: ClassDraft): ClassRequest {
  const code = draft.code.trim(), name = draft.name.trim()
  if (!code || !name || code.length > 50 || name.length > 150 || draft.description.length > 255) {
    throw new Error('pos.invalidClass')
  }
  const seen = new Set<string>()
  const item = draft.classType === 'ITEM'
  const options = draft.options.map((row, index) => {
    const source = row.source.trim()
    if (!source || (item ? !/^[1-9]\d*$/.test(source) || !Number.isSafeInteger(Number(source)) : source.length > 150)) {
      throw new Error('pos.invalidClassOption')
    }
    const key = source.toLowerCase()
    if (seen.has(key)) throw new Error('pos.duplicateClassOption')
    seen.add(key)
    const amount = normalizeSellingPrice(row.amount)
    if (amount === null) throw new Error('pos.invalidClassPrice')
    return {
      id: row.id, status: row.status, itemId: item ? Number(source) : null, remarkText: item ? null : source,
      additionalPrice: Number(amount), displayOrder: index + 1,
    }
  })
  return { code, name, classType: draft.classType, description: draft.description.trim() || null, status: draft.status, options }
}
