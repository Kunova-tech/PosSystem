import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { categoryNavigation, type MenuCategory } from '../services/categoryNavigation'
import { categoryImagePath } from '../services/categoryService'
import type { PosCatalogContext } from '../services/posCatalogService'

type Props = {
  categories: MenuCategory[]; selected: string
  position: 'top' | 'left' | 'right'; showImages: boolean; catalog: PosCatalogContext
  onSelect: (id: string) => void
}
function CategoryImage({ src }: { src: string }) {
  const [failed, setFailed] = useState(false)
  return failed ? null : <span className="waiter-demo__category-photo" aria-hidden="true"><img src={src} alt="" onError={() => setFailed(true)} /></span>
}
export function CategoryBrowser({ categories, selected, position, showImages, catalog, onSelect }: Props) {
  const { t } = useTranslation()
  const navigation = categoryNavigation(categories, selected)
  const activePath = new Set(navigation.path.map(category => category.id))
  const rootCategories = categoryNavigation(categories, '').children
  return <div className="waiter-demo__filters waiter-demo__folder-browser" data-browser-position={position} role="group" aria-label={t('pos.category')}>
    {navigation.path.length > 1 && <nav className="waiter-demo__category-path" aria-label={t('pos.category')}>
      <button type="button" aria-current={!selected ? 'page' : undefined} onClick={() => onSelect('')}>{t('pos.allDishes')}</button>
      {navigation.path.map(category => <span key={category.id}>
        <span aria-hidden="true">/</span>
        <button type="button" aria-current={selected === category.id ? 'page' : undefined} onClick={() => onSelect(category.id)}>{category.name}</button>
      </span>)}
    </nav>}
    <div className="waiter-demo__folder-options">
      <button className="waiter-demo__folder-entry" type="button" aria-pressed={!selected} onClick={() => onSelect('')}>{t('pos.allDishes')}</button>
      {rootCategories.map(category => <button key={category.id} className="waiter-demo__folder-entry" type="button" aria-pressed={activePath.has(category.id)} onClick={() => onSelect(category.id)}>
        {showImages && <CategoryImage src={categoryImagePath(catalog, category.id)} />}
        <span>{category.name}</span>
      </button>)}
    </div>
  </div>
}
