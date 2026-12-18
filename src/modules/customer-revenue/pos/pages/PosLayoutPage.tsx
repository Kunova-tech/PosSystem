import { useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { usePosCatalog } from '../hooks/usePosCatalog'
import { layoutKey, readLayout, defaultLayout, validGridDimension, type PosLayout } from '../services/posLayout'
import type { PosCatalogContext } from '../services/posCatalogService'
import './PosLayoutPage.css'
export function PosLayoutPage() {
  const { catalog, loading, error, retry } = usePosCatalog()
  const { t } = useTranslation()
  if (loading) return <p role="status">{t('pos.loadingPosCatalog')}</p>
  if (error) return <div><p role="alert">{t('pos.couldNotLoadPosCatalog')}</p><Button onClick={retry}>{t('pos.retry')}</Button></div>
  if (!catalog) return <p>{t('pos.selectCompanyOrGroup')}</p>
  return <LayoutEditor key={layoutKey(catalog)} catalog={catalog} />
}
function LayoutEditor({ catalog }: { catalog: PosCatalogContext }) {
  const { i18n } = useTranslation()
  const zh = i18n.language.startsWith('zh')
  const label = (en: string, cn: string) => zh ? cn : en
  const [draft, setDraft] = useState(() => readLayout(layoutKey(catalog)))
  const [message, setMessage] = useState('')
  const [columns, setColumns] = useState(String(draft.columns))
  const [rows, setRows] = useState(String(draft.rows))
  const validGrid = validGridDimension(Number(columns)) && validGridDimension(Number(rows))
  function changeDimension(field: 'columns' | 'rows', value: string) {
    if (field === 'columns') setColumns(value); else setRows(value)
    setMessage('')
    if (validGridDimension(Number(value))) update({ [field]: Number(value) })
  }
  function update(value: Partial<PosLayout>) { setDraft(current => ({ ...current, ...value })); setMessage('') }
  function save() {
    if (!validGrid) return
    try {
      localStorage.setItem(layoutKey(catalog), JSON.stringify(draft))
      window.dispatchEvent(new Event('pos-layout-change'))
      setMessage(label('Saved. Applied to POS FE Demo on this browser.', '已保存，并应用到此浏览器的 POS FE Demo。'))
    } catch { setMessage(label('Could not save settings. Please retry.', '无法保存设置，请重试。')) }
  }
  return <section className="pos-layout-editor">
    <h1>{label('POS Layout', 'POS 布局')}</h1>
    <p>{label('Columns × rows fit on one page and resize with the computer window. Arrange categories and the order total panel. Settings are saved for this company or group in this browser.', '列数 × 行数会完整显示在一页内，随电脑窗口大小缩放。可设置分类和总价栏位置。设置按公司或群组保存在当前浏览器。')}</p>
    <div className="pos-layout-editor__controls">
      <label>{label('Item columns (1–20)', '商品列数（1–20）')}<input type="number" min="1" max="20" step="1" value={columns} aria-invalid={!validGridDimension(Number(columns))} onChange={e => changeDimension('columns', e.target.value)} /></label>
      <label>{label('Item rows per page (1–20)', '每页商品行数（1–20）')}<input type="number" min="1" max="20" step="1" value={rows} aria-invalid={!validGridDimension(Number(rows))} onChange={e => changeDimension('rows', e.target.value)} /></label>
      <label>{label('Category position', '分类位置')}<select value={draft.categoryPosition} onChange={e => update({ categoryPosition: e.target.value as PosLayout['categoryPosition'] })}><option value="top">{label('Top', '上方')}</option><option value="left">{label('Left of items', '商品左边')}</option><option value="right">{label('Right of items', '商品右边')}</option></select></label>
      <label>{label('Category display', '分类显示')}<select value={draft.categoryDisplay} onChange={e => update({ categoryDisplay: e.target.value as PosLayout['categoryDisplay'] })}><option value="image">{label('Image and text', '图片和文字')}</option><option value="text">{label('Text only', '仅文字')}</option></select></label>
      <label>{label('Order total panel', '订单总价栏')}<select value={draft.side} onChange={e => update({ side: e.target.value as PosLayout['side'] })}><option value="left">{label('Left', '左边')}</option><option value="right">{label('Right', '右边')}</option></select></label>
      <label>{label('Item display', '商品显示')}<select value={draft.display} onChange={e => update({ display: e.target.value as PosLayout['display'] })}><option value="image">{label('Image and text', '图片和文字')}</option><option value="text">{label('Text only', '仅文字')}</option></select></label>
      <label><input type="checkbox" checked={draft.descriptions} onChange={e => update({ descriptions: e.target.checked })} /> {label('Show descriptions', '显示商品描述')}</label>
    </div>
    {!validGrid && <p role="alert">{label('Enter whole numbers from 1 to 20 for columns and rows.', '列数和行数请输入 1 至 20 的整数。')}</p>}
    <h2>{label('Live preview', '即时预览')}</h2>
    <div className="pos-layout-preview" data-side={draft.side} style={{ '--layout-size': draft.columns, '--layout-rows': draft.rows } as CSSProperties}>
      <div className="pos-layout-preview__menu" data-category-position={draft.categoryPosition}>
      <div className="pos-layout-preview__categories" aria-label={label('Categories', '分类')}>{[label('All dishes', '全部商品'), label('Hotpot', '火锅'), label('Drinks', '饮料')].map((name, i) => <span key={name}>{draft.categoryDisplay === 'image' && i > 0 && <span aria-hidden="true">{i === 1 ? '🍲' : '🥤'}</span>}{name}</span>)}</div>
      <div className="pos-layout-preview__items">{Array.from({ length: draft.columns * draft.rows }, (_, i) => <div key={i}>{draft.display === 'image' && <span aria-hidden="true">🍲</span>}<strong>{label('Item', '商品')} {i+1}</strong>{draft.descriptions && <small>{label('Description', '描述')}</small>}<small>RM 12.00</small></div>)}</div>
      </div>
      <aside><h3>{label('Order', '订单')}</h3><p>{label('Item', '商品')} 1 × 1</p><strong>{label('Total', '总价')}<br />RM 12.00</strong></aside>
    </div>
    <div className="pos-layout-editor__actions"><Button disabled={!validGrid} onClick={save}>{label('Save layout', '保存布局')}</Button><Button onClick={() => { setDraft(defaultLayout); setColumns(String(defaultLayout.columns)); setRows(String(defaultLayout.rows)); setMessage('') }}>{label('Restore defaults', '恢复默认')}</Button><span role="status">{message}</span></div>
  </section>
}
