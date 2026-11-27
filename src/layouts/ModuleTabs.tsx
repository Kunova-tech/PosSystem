import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { findModuleByPath } from '@/navigation/sidebarNav'
import { useNavLabel } from '@/i18n/useNavLabel'
import './TopTabs.css'
import { useIdentityNavigationAccess } from '@/modules/core/identity/IdentityNavigationAccess'
import { useCompanyStore } from '@/stores/companyStore'

/**
 * Secondary navigation for the module the current route belongs to.
 * Renders a full-width tab strip directly under the app header.
 */
export function ModuleTabs() {
  const location = useLocation()
  const { canOpen, loading } = useIdentityNavigationAccess()
  const hasEntitySelection = useCompanyStore(state => Boolean(state.companyId || state.selectedGroupId))
  const hideScopedNavigation = location.pathname.startsWith('/system/core/') && !hasEntitySelection
  const { t, i18n } = useTranslation()
  const navLabel = useNavLabel()
  const match = useMemo(() => findModuleByPath(location.pathname), [location.pathname])
  const tabsRef = useRef<HTMLDivElement>(null)
  const [indicator, setIndicator] = useState<{moduleId:string;left:number;width:number} | null>(null)
  const visibleItems = hideScopedNavigation ? [] : match?.items.filter(item => canOpen(item.path)) ?? []
  const moduleId = match?.module.id
  const itemSignature = visibleItems.map(item => item.id).join('|')

  useLayoutEffect(() => {
    const tabs = tabsRef.current
    if (!tabs || !moduleId) { setIndicator(null); return }
    const updateIndicator = () => {
      const active = tabs.querySelector<HTMLElement>('a[aria-current="page"]')
      if (!active) { setIndicator(null); return }
      const left = active.offsetLeft
      const width = active.offsetWidth
      setIndicator(current => current?.moduleId === moduleId && current.left === left && current.width === width
        ? current : {moduleId,left,width})
    }
    updateIndicator()
    const observer = new ResizeObserver(updateIndicator)
    observer.observe(tabs)
    tabs.querySelectorAll('a').forEach(tab => observer.observe(tab))
    return () => observer.disconnect()
  }, [location.pathname,moduleId,itemSignature,i18n.resolvedLanguage,loading,hideScopedNavigation])

  if (!match || hideScopedNavigation) {
    return null
  }

  return (
    <nav className="top-tabs top-tabs--pages" aria-label={t('sidebar.moduleSections', { module: navLabel(match.module) })}>
      <div className="top-tabs__inner" ref={tabsRef}>
        {loading && location.pathname.startsWith('/system/core/') && (
          <span className="top-tabs__tab" role="status">{t('common.loading')}</span>
        )}
        {visibleItems.map((item) => (
          <NavLink
            key={item.id}
            to={item.path}
            className={({ isActive }) =>
              ['top-tabs__tab', isActive ? 'top-tabs__tab--active' : ''].filter(Boolean).join(' ')
            }
          >
            {navLabel(item)}
          </NavLink>
        ))}
        {indicator && indicator.moduleId === moduleId ? <span className="top-tabs__page-indicator" aria-hidden="true" style={{transform:`translateX(${indicator.left}px)`,width:`calc(${indicator.width}px - 1.3rem)`}} /> : null}
      </div>
    </nav>
  )
}
