import { memo, useState } from 'react'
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
export const CategoryBrowser = memo(function CategoryBrowser({ categories, selected, position, showImages, catalog, onSelect }: Props) {
  const { t } = useTranslation()
  const navigation = categoryNavigation(categories, selected)
  const activePath = new Set(navigation.path.map(category => category.id))
  // One group of choices for every level opened below the selected main category.
  const levels = navigation.path
    .map(parent => ({ parent, children: categories.filter(category => category.parentId === parent.id) }))
    .filter(level => level.children.length > 0)
  const rootCategories = categoryNavigation(categories, '').children
  return <div className="waiter-demo__filters waiter-demo__folder-browser" data-browser-position={position} role="group" aria-label={t('pos.category')}>
    <div className="waiter-demo__folder-options">
      <button className="waiter-demo__folder-entry" type="button" aria-pressed={!selected} onClick={() => onSelect('')}>{t('pos.allDishes')}</button>
      {rootCategories.map(category => <button key={category.id} className="waiter-demo__folder-entry" type="button" aria-pressed={activePath.has(category.id)} onClick={() => onSelect(category.id)}>
        {showImages && <CategoryImage src={categoryImagePath(catalog, category.id)} />}
        <span>{category.name}</span>
      </button>)}
    </div>
    {levels.length > 0 && <div className="waiter-demo__subcategories">
      {levels.map(({ parent, children }, depth) => <div key={parent.id} className="waiter-demo__subcategory-level" role="group" aria-label={parent.name}>
        <button type="button" aria-pressed={selected === parent.id} onClick={() => onSelect(parent.id)}>{t('pos.allSubcategories')}</button>
        {children.map(category => <button key={category.id} type="button" aria-pressed={navigation.path[depth + 1]?.id === category.id} onClick={() => onSelect(category.id)}>{category.name}</button>)}
      </div>)}
    </div>}
  </div>
})
