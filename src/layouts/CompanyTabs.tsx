import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { findCompanyGroup, useCompanyStore } from '@/stores/companyStore'
import { IconBuilding } from '@/components/navigation/SidebarIcons'
import './TopTabs.css'

/**
 * Persistent company picker for the active company's group.
 */
export function CompanyTabs() {
  const companies = useCompanyStore((state) => state.companies)
  const groups = useCompanyStore((state) => state.groups)
  const companyId = useCompanyStore((state) => state.companyId)
  const selectedGroupId = useCompanyStore((state) => state.selectedGroupId)
  const setCompany = useCompanyStore((state) => state.setCompany)
  const setSelectedGroup = useCompanyStore((state) => state.setSelectedGroup)
  const { t } = useTranslation()

  const companyGroup = useMemo(() => findCompanyGroup(groups, companyId), [groups, companyId])
  const group = useMemo(
    () => groups.find((item) => item.id === selectedGroupId) ?? companyGroup ?? null,
    [groups, selectedGroupId, companyGroup],
  )

  const members = useMemo(() => {
    const byId = new Map(companies.map((item) => [item.value, item]))
    const companyIds = group?.companyIds ?? companies.map((item) => item.value)
    return companyIds
      .map((id) => byId.get(id))
      .filter((item): item is { value: string; label: string } => Boolean(item))
  }, [group, companies])

  if (groups.length === 0 && companies.length === 0) {
    return null
  }

  function handleGroupSelect(groupId: string) {
    setSelectedGroup(selectedGroupId === groupId && !companyId ? null : groupId)
  }

  function handleSelect(memberId: string) {
    setCompany(memberId === companyId ? '' : memberId)
  }

  return (
    <div className="company-switcher">
      {groups.length > 0 ? <nav className="top-tabs" aria-label={t('sidebar.groupCompanies')} data-company-strip="true">
        <span className="top-tabs__label">{t('sidebar.groupLabel')}</span>
        <div className="top-tabs__inner">
          {groups.map((item) => {
            const active = item.id === selectedGroupId
            return <button key={item.id} type="button" className={['top-tabs__tab', active ? 'top-tabs__tab--active' : ''].filter(Boolean).join(' ')} aria-pressed={active} onClick={() => handleGroupSelect(item.id)}>{item.name}</button>
          })}
        </div>
      </nav> : null}
      <nav className="top-tabs" aria-label={group ? t('sidebar.companiesInGroup', { group: group.name }) : t('sidebar.groupCompanies')} data-company-strip="true">
        <span className="top-tabs__label">{t('sidebar.companyLabel')}</span>
        <div className="top-tabs__inner">
          {members.map((company) => {
            const active = company.value === companyId
            return <button key={company.value} type="button" className={['top-tabs__tab', active ? 'top-tabs__tab--active' : ''].filter(Boolean).join(' ')} aria-current={active ? 'true' : undefined} onClick={() => handleSelect(company.value)}><IconBuilding aria-hidden="true" />{company.label}</button>
          })}
        </div>
      </nav>
    </div>
  )
}
