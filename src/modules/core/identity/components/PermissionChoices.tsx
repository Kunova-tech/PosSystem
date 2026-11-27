import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { IconSpark } from '@/components/navigation/SidebarIcons'
import { IconAlertTriangle, IconChevronDown, IconShield } from '@/components/icons/Icons'
import { accessPermissionGroups, accessPermissionRisks } from '../mock/rolesAndAccess'
import '../pages/RolesAndAccessPage.css'

export const permissionCodeByOption: Record<string, string> = {
  viewEmployees: 'identity.employees.read',
  requireEmployeeMfa: 'identity.employees.mfa.require',
  createEmployees: 'identity.employees.create',
  editEmployees: 'identity.employees.update',
  deleteEmployees: 'identity.employees.delete',
  viewOrganization: 'organization.read',
  createOrganization: 'organization.create',
  updateOrganization: 'organization.update',
  deleteOrganization: 'organization.delete',
  viewActivity: 'audit.read',
  viewRoles: 'roles.read',
  createRoles: 'roles.create',
  renameRoles: 'roles.rename',
  changeRolePermissions: 'roles.permissions.update',
  changeRoleStatus: 'roles.status.update',
  assignRoles: 'roles.assign',
  deleteRoles: 'roles.delete',
}

export const permissionOptionByCode = Object.fromEntries(
  Object.entries(permissionCodeByOption).map(
    ([option, code]) => [code, option]
  )
)

const viewDependencies = [
  { view: 'viewEmployees', actions: ['createEmployees', 'editEmployees', 'deleteEmployees', 'requireEmployeeMfa'] },
  { view: 'viewOrganization', actions: ['createOrganization', 'updateOrganization', 'deleteOrganization'] },
  { view: 'viewRoles', actions: ['createRoles', 'renameRoles', 'changeRolePermissions', 'changeRoleStatus', 'assignRoles', 'deleteRoles'] },
]
function RiskExplanation({ explanation, children, className = '' }: { explanation: string; children: ReactNode; className?: string }) {
  const { t } = useTranslation()
  const descriptionId = useId()
  const anchorRef = useRef<HTMLSpanElement>(null)
  const tooltipRef = useRef<HTMLSpanElement>(null)
  const [showHint, setShowHint] = useState(false)
  const [pinned, setPinned] = useState(false)
  const visible = showHint || pinned

  useLayoutEffect(() => {
    if (!visible || !explanation) return
    function position() {
      const anchor = anchorRef.current
      const tooltip = tooltipRef.current
      if (!anchor || !tooltip) return
      const rect = anchor.getBoundingClientRect()
      const inset = 12
      const left = Math.max(inset, Math.min(rect.left, window.innerWidth - tooltip.offsetWidth - inset))
      const above = rect.top - tooltip.offsetHeight - 8
      tooltip.style.left = `${left}px`
      tooltip.style.top = `${above >= inset ? above : Math.max(inset, Math.min(rect.bottom + 8, window.innerHeight - tooltip.offsetHeight - inset))}px`
      tooltip.style.visibility = 'visible'
    }
    function dismiss(event: KeyboardEvent) { if (event.key === 'Escape') { setShowHint(false); setPinned(false) } }
    position()
    const observer = new ResizeObserver(position)
    if (tooltipRef.current) observer.observe(tooltipRef.current)
    window.addEventListener('scroll', position, true)
    window.addEventListener('resize', position)
    document.addEventListener('keydown', dismiss)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', position, true)
      window.removeEventListener('resize', position)
      document.removeEventListener('keydown', dismiss)
    }
  }, [visible, explanation])

  return <span ref={anchorRef} className={`roles-access__permission-option ${className}`} onMouseEnter={() => setShowHint(true)} onMouseLeave={() => setShowHint(false)} onFocus={() => setShowHint(true)} onBlur={() => { setShowHint(false); setPinned(false) }}>
    {children || <button type="button" className="roles-access__group-hint" aria-describedby={descriptionId} aria-expanded={visible} onClick={() => setPinned(value => !value)}><IconShield />{t('access.groupRisk')}</button>}
    <span id={descriptionId} hidden>{explanation}</span>
    {explanation && visible && createPortal(<span ref={tooltipRef} className="roles-access__risk-tooltip" aria-hidden="true">{explanation}</span>, anchorRef.current?.closest('dialog') ?? document.body)}
  </span>
}

function PermissionOption({ id, selected, disabled, onToggle }: { id: string; selected: boolean; disabled: boolean; onToggle: () => void }) {
  const { t } = useTranslation()
  const descriptionId = useId()
  const definition = accessPermissionRisks[id]
  const explanation = definition ? t(definition.hintKey) : ''
  const destructive = definition?.kind === 'destructive'
  return <RiskExplanation explanation={explanation}>
    <Button variant="secondary" disabled={disabled} className="roles-access__permission" aria-pressed={selected} aria-describedby={definition ? descriptionId : undefined} onClick={onToggle}>
      {t(`access.${id}`)}
      {(destructive || id === 'requireEmployeeMfa') && <span className="roles-access__risk" aria-hidden="true"><IconAlertTriangle /></span>}
    </Button>
    {definition && <span id={descriptionId} hidden>{explanation}</span>}
  </RiskExplanation>
}

export function PermissionChoices({ permissions, onChange: onPermissionsChange, idPrefix, disabled = false, query = '', availableOptions, catalog = [] }: { permissions: string[]; onChange: (next: string[]) => void; idPrefix: string; disabled?: boolean; query?: string; availableOptions?: ReadonlySet<string>; catalog?: { code: string; permissionName: string }[] }) {
  const { t } = useTranslation()
  const groups = accessPermissionGroups.map(group => ({ ...group, permissions: group.permissions.filter(option => !availableOptions || availableOptions.has(option)) })).filter(group => group.permissions.length > 0)
  function onChange(next: string[]) {
    let selection = next
    for (const { view, actions } of viewDependencies) {
      if (permissions.includes(view) && !selection.includes(view)) {
        selection = selection.filter(option => !actions.includes(option))
      } else if (!selection.includes(view) && actions.some(option => selection.includes(option))) {
        selection = [...selection, view]
      }
    }
    onPermissionsChange(selection)
  }
  const searchQuery = query.trim().toLocaleLowerCase()
  const matchesSystem = t('access.system').toLocaleLowerCase().includes(searchQuery)
  const matchingPermissions = groups.flatMap(group => group.permissions.filter(id => matchesSystem || t(`access.${group.key}`, { defaultValue: group.key }).toLocaleLowerCase().includes(searchQuery) || t(`access.${id}`, { defaultValue: id }).toLocaleLowerCase().includes(searchQuery)))
  const allSystemSelected = matchingPermissions.every(id => permissions.includes(id))
  const aiPermissions = catalog.filter(item => item.code.startsWith('ai.'))
  const visibleAi = aiPermissions.filter(item => t('access.ai').toLowerCase().includes(searchQuery) || (item.permissionName + ' ' + item.code).toLowerCase().includes(searchQuery))
  const hasResults = matchesSystem || groups.some(group => t(`access.${group.key}`, { defaultValue: group.key }).toLocaleLowerCase().includes(searchQuery) || group.permissions.some(id => t(`access.${id}`, { defaultValue: id }).toLocaleLowerCase().includes(searchQuery)))
  return <div className={`roles-access__groups${disabled ? ' roles-access__groups--disabled' : ''}`} aria-disabled={disabled} title={disabled ? t('access.disabledPermissions') : undefined}>
    {!hasResults && !visibleAi.length && <p className="roles-access__empty" role="status">{t('access.noPermissionResults')}</p>}
    {aiPermissions.length > 0 && visibleAi.length > 0 && (
      <div className="roles-access__tree-wrapper">
        <details className="roles-access__system-tree" key={`ai-${idPrefix}-${searchQuery}`} open={searchQuery.length > 0}>
          <summary>
            <IconChevronDown aria-hidden="true" />
            <IconSpark aria-hidden="true" />
            <span>{t('access.ai')}</span>
            <span className="roles-access__tree-count">{aiPermissions.filter(item => permissions.includes(item.code)).length}/{aiPermissions.length}</span>
            <Button variant="ghost" className="roles-access__tree-select" disabled={disabled} onClick={event => {
              event.preventDefault()
              event.stopPropagation()
              const visibleCodes = visibleAi.map(item => item.code)
              const allSelected = visibleCodes.every(code => permissions.includes(code))
              onChange(allSelected ? permissions.filter(code => !visibleCodes.includes(code)) : [...new Set([...permissions, ...visibleCodes])])
            }}>{t(visibleAi.every(item => permissions.includes(item.code)) ? 'access.clear' : 'access.selectAll')}</Button>
          </summary>
          <div className="roles-access__tree-children">
            <div className="roles-access__permissions">
              {visibleAi.map(item => (
                <Button key={item.code} variant="secondary" className="roles-access__permission"
                  disabled={disabled} aria-pressed={permissions.includes(item.code)}
                  onClick={() => onChange(permissions.includes(item.code)
                    ? permissions.filter(code => code !== item.code) : [...permissions, item.code])}>
                  {item.permissionName || item.code}
                </Button>
              ))}
            </div>
          </div>
        </details>
      </div>
    )}
    {hasResults && <div className="roles-access__tree-wrapper"><details className="roles-access__system-tree" key={`${idPrefix}-${searchQuery}`} open={searchQuery.length > 0}>
      <summary><IconChevronDown aria-hidden="true" /><IconShield aria-hidden="true" /><span>{t('access.system')}</span><span className="roles-access__tree-count">{groups.flatMap(group => group.permissions).filter(option => permissions.includes(option)).length}/{groups.reduce((sum, group) => sum + group.permissions.length, 0)}</span><Button className="roles-access__tree-select" variant="ghost" disabled={disabled} onClick={event => { event.preventDefault(); event.stopPropagation(); onChange(allSystemSelected ? permissions.filter(id => !(matchingPermissions as string[]).includes(id)) : [...new Set([...permissions, ...matchingPermissions])]); }}>{t(allSystemSelected ? 'access.clear' : 'access.selectAll')}</Button></summary>

      <div className="roles-access__tree-children">
        {groups.map(group => {
          const normalizedQuery = query.trim().toLocaleLowerCase()
          const visible: readonly string[] = group.permissions.filter(id => matchesSystem || t(`access.${group.key}`, { defaultValue: group.key }).toLocaleLowerCase().includes(normalizedQuery) || t(`access.${id}`, { defaultValue: id }).toLocaleLowerCase().includes(normalizedQuery))
          if (!visible.length) return null
          const count = group.permissions.filter(id => permissions.includes(id)).length
          const all = visible.every(id => permissions.includes(id))
          return <div className="roles-access__tree-wrapper roles-access__tree-wrapper--category" key={group.key}><details className="roles-access__group roles-access__tree-group" open={searchQuery.length > 0}>
            <summary><IconChevronDown aria-hidden="true" /><span id={`${idPrefix}-${group.key}`}>{t(`access.${group.key}`)}</span><span className="roles-access__tree-count">{count}/{group.permissions.length}</span><Button className="roles-access__tree-select" variant="ghost" disabled={disabled} onClick={event => { event.preventDefault(); event.stopPropagation(); onChange(all ? permissions.filter(id => !visible.includes(id)) : [...new Set([...permissions, ...visible])]); }}>{t(all ? 'access.clear' : 'access.selectAll')}</Button>          {(group.key === 'accounts' || group.key === 'rolesAndAccess') && <span className="roles-access__heading-hint" onClick={event => { event.preventDefault(); event.stopPropagation() }}><RiskExplanation className="roles-access__group-explanation" explanation={t(group.key === 'accounts' ? 'access.accountsGroupHint' : 'access.rolesGroupHint')}>{null}</RiskExplanation></span>}</summary>

            <div className="roles-access__permissions">{visible.map(id => <PermissionOption key={id} id={id} selected={permissions.includes(id)} disabled={disabled} onToggle={() => onChange(permissions.includes(id) ? permissions.filter(value => value !== id) : [...permissions, id])} />)}</div>
          </details></div>
        })}
      </div></details></div>}
  </div>
}

