import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TextField } from '@/components/ui/TextField'
import { IconSearch } from '@/components/icons/Icons'
import { PermissionChoices, permissionCodeByOption, permissionOptionByCode } from './PermissionChoices'

export type PermissionCatalogItem = { id: string; code: string; permissionName: string }

const dependencies: Record<string, string[]> = {
  'roles.assign': ['roles.read', 'identity.employees.read'],
  'roles.create': ['roles.read'],
  'roles.rename': ['roles.read'],
  'roles.permissions.update': ['roles.read'],
  'roles.status.update': ['roles.read'],
  'roles.delete': ['roles.read'],
  'identity.employees.mfa.require': ['identity.employees.read'],
  'identity.employees.create': ['identity.employees.read'],
  'identity.employees.update': ['identity.employees.read'],
  'identity.employees.delete': ['identity.employees.read'],
  'organization.create': ['organization.read'],
  'organization.update': ['organization.read'],
  'organization.delete': ['organization.read'],
}

export function MemberPermissionSelection({ catalog, selectedIds, disabled, onChange }: {
  catalog: PermissionCatalogItem[]
  selectedIds: string[]
  disabled: boolean
  onChange: (ids: string[]) => void
}) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const idPrefix = useId()
  const byId = new Map(catalog.map(item => [item.id, item]))
  const availableOptions = new Set(catalog.map(item => permissionOptionByCode[item.code]).filter(Boolean))
  const selectedOptions = selectedIds.map(id => permissionOptionByCode[byId.get(id)?.code ?? ''] ?? byId.get(id)?.code ?? id)
  function changeSelection(ids: string[]) {
    const next = new Set(ids)
    const removedCodes = new Set(selectedIds.filter(id => !next.has(id)).map(id => byId.get(id)?.code))
    for (const item of catalog) {
      if (dependencies[item.code]?.some(code => removedCodes.has(code))) next.delete(item.id)
    }
    for (const item of catalog) {
      if (!next.has(item.id)) continue
      for (const code of dependencies[item.code] ?? []) {
        const dependency = catalog.find(permission => permission.code === code)
        if (dependency) next.add(dependency.id)
      }
    }
    onChange([...next])
  }

  function changeOptions(options: string[]) {
    const ids = options.flatMap(option => {
      const permission = catalog.find(item => item.code === (permissionCodeByOption[option] ?? option))
      return permission ? [permission.id] : []
    })
    changeSelection([...selectedIds.filter(id => !byId.has(id)), ...ids])
  }

  return <div className="member-permission-selection roles-access">
    <div className="roles-access__search-row">
      <div className="roles-access__access-search">
        <IconSearch aria-hidden="true" />
        <TextField type="search" value={search} onChange={event => setSearch(event.target.value)}
          aria-label={t('access.searchPermissionCategories')} placeholder={t('access.searchPermissionCategories')} />
      </div>
      <span className="roles-access__selected-total">{t('access.roleMeta', { count: selectedIds.length })}</span>
    </div>
    <PermissionChoices permissions={selectedOptions} onChange={changeOptions}
      idPrefix={idPrefix} query={search} disabled={disabled} availableOptions={availableOptions} catalog={catalog} />
  </div>
}
