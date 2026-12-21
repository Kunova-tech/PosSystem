import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type MenuCategory } from '../services/categoryNavigation'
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
  return <div className="waiter-demo__filters" data-browser-position={position} role="group" aria-label={t('pos.category')}>
    <button type="button" aria-pressed={!selected} onClick={() => onSelect('')}>{t('pos.allDishes')}</button>
    {categories.map(category => <button key={category.id} type="button" aria-pressed={selected === category.id} onClick={() => onSelect(category.id)}>
      {showImages && <CategoryImage src={categoryImagePath(catalog, category.id)} />}{category.name}
    </button>)}
  </div>
}
