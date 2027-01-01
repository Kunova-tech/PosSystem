import { useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { FormField } from '@/components/ui/FormField'
import { SidebarSelect } from '@/components/navigation/SidebarSelect'
import { TablePanel } from '@/components/ui/TablePanel'
import { TextField } from '@/components/ui/TextField'
import { Button } from '@/components/ui/Button'
import { usePosCatalog } from '../hooks/usePosCatalog'
import { layoutKey, readLayout, defaultLayout, validGridDimension, type PosLayout } from '../services/posLayout'
import type { PosCatalogContext } from '../services/posCatalogService'
import './CategoriesPage.css'
import './PosDirectory.css'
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
  return <main className="pos-categories pos-layout-page"><TablePanel className="pos-categories__panel pos-layout-editor">
    {/* <header className="pos-layout-editor__header"><h1>{label('POS Layout', 'POS 布局')}</h1>
    <p>{label('Columns × rows fit on one page and resize with the computer window. Arrange categories and the order total panel. Settings are saved for this company or group in this browser.', '列数 × 行数会完整显示在一页内，随电脑窗口大小缩放。可设置分类和总价栏位置。设置按公司或群组保存在当前浏览器。')}</p>
    </header> */}
    <div className="pos-layout-editor__workspace">
    <section className="pos-layout-editor__settings"><h2>{label('Display settings', '显示设置')}</h2>
    <div className="pos-layout-editor__controls">
      <FormField label={label('Item columns (1–20)', '商品列数（1–20）')} htmlFor="pos-layout-columns">
        <TextField id="pos-layout-columns" type="number" min="1" max="20" step="1" value={columns} aria-invalid={!validGridDimension(Number(columns))} onChange={e => changeDimension('columns', e.target.value)} />
      </FormField>
      <FormField label={label('Item rows (1–20)', '商品行数（1–20）')} htmlFor="pos-layout-rows">
        <TextField id="pos-layout-rows" type="number" min="1" max="20" step="1" value={rows} aria-invalid={!validGridDimension(Number(rows))} onChange={e => changeDimension('rows', e.target.value)} />
      </FormField>
      <FormField className="pos-layout-editor__select" label={label('Category position', '分类位置')} htmlFor="pos-layout-categoryPosition">
        <SidebarSelect menuPortal hideLabel id="pos-layout-categoryPosition" label={label('Category position', '分类位置')} value={draft.categoryPosition} onChange={value => update({ categoryPosition: value as PosLayout['categoryPosition'] })} options={[{ value: 'top', label: label('Top', '上方') }, { value: 'left', label: label('Left of items', '商品左边') }, { value: 'right', label: label('Right of items', '商品右边') }]} />
      </FormField>
      <FormField className="pos-layout-editor__select" label={label('Category display', '分类显示')} htmlFor="pos-layout-categoryDisplay">
        <SidebarSelect menuPortal hideLabel id="pos-layout-categoryDisplay" label={label('Category display', '分类显示')} value={draft.categoryDisplay} onChange={value => update({ categoryDisplay: value as PosLayout['categoryDisplay'] })} options={[{ value: 'image', label: label('Image and text', '图片和文字') }, { value: 'text', label: label('Text only', '仅文字') }]} />
      </FormField>
      <FormField className="pos-layout-editor__select" label={label('Order total panel', '订单总价栏')} htmlFor="pos-layout-side">
        <SidebarSelect menuPortal hideLabel id="pos-layout-side" label={label('Order total panel', '订单总价栏')} value={draft.side} onChange={value => update({ side: value as PosLayout['side'] })} options={[{ value: 'left', label: label('Left', '左边') }, { value: 'right', label: label('Right', '右边') }]} />
      </FormField>
      <FormField className="pos-layout-editor__select" label={label('Item display', '商品显示')} htmlFor="pos-layout-display">
        <SidebarSelect menuPortal hideLabel id="pos-layout-display" label={label('Item display', '商品显示')} value={draft.display} onChange={value => update({ display: value as PosLayout['display'] })} options={[{ value: 'image', label: label('Image and text', '图片和文字') }, { value: 'text', label: label('Text only', '仅文字') }]} />
      </FormField>
      <FormField className="pos-layout-editor__select" label={label('Item font size', '商品字体大小')} htmlFor="pos-layout-font-size">
        <SidebarSelect menuPortal hideLabel id="pos-layout-font-size" label={label('Item font size', '商品字体大小')} value={String(draft.fontSize)} onChange={value => update({ fontSize: Number(value) })} options={[10,12,14,16,18,20].map(size => ({ value: String(size), label: size + ' px' }))} />
      </FormField>
      <FormField className="pos-layout-editor__select" label={label('Show descriptions', '显示商品描述')} htmlFor="pos-layout-descriptions">
        <SidebarSelect menuPortal hideLabel id="pos-layout-descriptions" label={label('Show descriptions', '显示商品描述')} value={draft.descriptions ? 'show' : 'hide'} onChange={value => update({ descriptions: value === 'show' })} options={[{ value: 'show', label: label('Show', '显示') }, { value: 'hide', label: label('Hide', '隐藏') }]} />
      </FormField>
    </div>
    {!validGrid && <p role="alert">{label('Enter whole numbers from 1 to 20 for columns and rows.', '列数和行数请输入 1 至 20 的整数。')}</p>}
    </section>
    <section className="pos-layout-editor__preview-panel">
    <h2 id="pos-layout-preview-title">{label('Sample preview', '示例预览')}</h2>
    <div className="pos-layout-preview-scroll" role="region" aria-labelledby="pos-layout-preview-title" tabIndex={0}>
    <div className="pos-layout-preview" data-side={draft.side} data-display={draft.display} style={{ '--pos-font-size': draft.fontSize + 'px', '--layout-size': draft.columns, '--layout-rows': draft.rows } as CSSProperties}>
      <div className="pos-layout-preview__menu" data-category-position={draft.categoryPosition}>
      <div className="pos-layout-preview__categories" aria-label={label('Categories', '分类')}>{[label('All dishes', '全部商品'), label('Hotpot', '火锅'), label('Drinks', '饮料')].map((name, i) => <span key={name}>{draft.categoryDisplay === 'image' && i > 0 && <span aria-hidden="true">{i === 1 ? '🍲' : '🥤'}</span>}{name}</span>)}</div>
      <div className="pos-layout-preview__items">{Array.from({ length: draft.columns * draft.rows }, (_, i) => <div key={i}>{draft.display === 'image' && <span className="pos-layout-preview__photo" aria-hidden="true">🍲</span>}<div className="pos-layout-preview__item-copy"><strong>{label('Item', '商品')} {i+1}</strong>{draft.descriptions && <small>{label('Description', '描述')}</small>}<small className="pos-layout-preview__price">RM 12.00</small></div></div>)}</div>
      </div>
      <aside className="pos-layout-preview__order">
        <header><div><h3>T6 · {label('Ordered', '已下单')}</h3><small>{label('Current order', '当前订单')}</small></div><span className="pos-layout-preview__count">0 {label('items', '份')}</span></header>
        <div className="pos-layout-preview__empty"><strong>{label('No dishes queued', '尚未添加菜品')}</strong><small>{label('Tap a dish to add it to this table.', '点击菜品，将其添加到本桌订单。')}</small></div>
        <div className="pos-layout-preview__keypad" aria-hidden="true">{[1,2,3,'+',4,5,6,'−',7,8,9,label('More', '更多')].map(key => <span key={key}>{key}</span>)}</div>
        <footer><div><span>{label('Draft subtotal', '待提交小计')}</span><strong>RM 0.00</strong></div><span className="pos-layout-preview__send">{label('Save and send', '保存并送单')}</span></footer>
      </aside>
    </div>
    </div>
    </section>
    </div>
    <div className="pos-layout-editor__actions">
      <Button variant="secondary" onClick={() => { setDraft(defaultLayout); setColumns(String(defaultLayout.columns)); setRows(String(defaultLayout.rows)); setMessage('') }}>
        {label('Restore defaults', '恢复默认')}
      </Button>
      <span role="status">{message}</span>
      <Button className="pos-layout-editor__save" disabled={!validGrid} onClick={save}>
        {label('Save layout', '保存布局')}
      </Button>
    </div>
  </TablePanel></main>
}
