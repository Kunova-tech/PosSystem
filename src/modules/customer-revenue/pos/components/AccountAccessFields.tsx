import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { EmployeeEntityAccessSelection } from '@/modules/core/identity/components/EmployeeEntityAccessSelection'
import { useCompanyStore } from '@/stores/companyStore'
import { fetchPosCatalog, type PosCatalogContext, type PosCatalogOwner } from '../services/posCatalogService'
import { fetchAccountGrants, type Account, type AccountGrant, type AccountGrantChange } from '../services/accountService'

type Scope = { key: string; name: string; owner: PosCatalogOwner; context?: PosCatalogContext }
export function AccountAccessFields({ account, catalog, busy, onChange, onReady }: { account: Account | null; catalog: PosCatalogContext; busy: boolean; onChange: (changes: AccountGrantChange[]) => void; onReady: (ready: boolean) => void }) {
  const { i18n } = useTranslation()
  const text = (en: string, zh: string) => i18n.language.startsWith('zh') ? zh : en
  const companies = useCompanyStore(state => state.companies)
  const groups = useCompanyStore(state => state.groups)
  const options = useMemo<Scope[]>(() => {
    const values: Scope[] = [
      ...groups.map(group => ({ key: 'group:' + group.id.replace(/^group-/, ''), name: group.name, owner: { type: 'group' as const, id: group.id.replace(/^group-/, '') } })),
      ...companies.map(company => ({ key: 'company:' + company.value, name: company.label, owner: { type: 'company' as const, id: company.value } })),
    ]
    const current = catalog.type + ':' + catalog.id
    if (catalog.type !== 'central' && !values.some(value => value.key === current)) values.push({ key: current, name: current, owner: { type: catalog.type, id: catalog.id } })
    return values
  }, [companies, groups, catalog.type, catalog.id])
  const [scopes, setScopes] = useState<Scope[]>([])
  const [initial, setInitial] = useState<AccountGrant[]>([])
  const [settings, setSettings] = useState<Record<string, AccountGrant>>({})
  const [selected, setSelected] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [loadFailed, setLoadFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setError(''); setLoadFailed(false); setScopes([])
    void (async () => {
      try {
        const [grants, contexts] = await Promise.all([
          account ? fetchAccountGrants(catalog, account.id, controller.signal) : Promise.resolve<AccountGrant[]>([{ catalogId: catalog.catalogId, status: 'ACTIVE' }]),
          Promise.allSettled(options.map(option => fetchPosCatalog(option.owner, controller.signal))),
        ])
        if (controller.signal.aborted) return
        const loaded = options.map((option, index) => {
          const result = contexts[index]
          return { ...option, context: result.status === 'fulfilled' ? result.value : undefined }
        })
        const next: Record<string, AccountGrant> = {}
        const chosen: string[] = []
        for (const scope of loaded) {
          if (!scope.context) continue
          const grant = grants.find(value => value.catalogId === scope.context!.catalogId)
          next[scope.key] = grant ?? { catalogId: scope.context.catalogId, status: 'ACTIVE' }
          if (grant) chosen.push(scope.key)
        }
        setScopes(loaded); setInitial(grants); setSettings(next); setSelected(chosen)
      } catch {
        if (!controller.signal.aborted) { setLoadFailed(true); setError('load') }
      } finally { if (!controller.signal.aborted) setLoading(false) }
    })()
    return () => controller.abort()
  }, [catalog, account?.id, options, revision])
  const changes: AccountGrantChange[] = scopes.flatMap(scope => {
    if (!scope.context) return []
    const value = settings[scope.key]
    const before = initial.find(grant => grant.catalogId === scope.context!.catalogId)
    const granted = selected.includes(scope.key)
    if ((!before && !granted) || (before && granted && before.status === value.status)) return []
    return [{ ...value, granted }]
  })
  const unavailable = scopes.filter(scope => !scope.context)
  useEffect(() => {
    onReady(!loading && !loadFailed)
    onChange(changes)
  }, [loading, loadFailed, scopes, initial, settings, selected, onChange, onReady])
  return <div className="pos-accounts__grant-form pos-accounts__wide">
    <p>{text('Select the groups and companies this account can log in to with the same username and password.', '选择此账号可以登录的集团与公司，使用同一账号密码。')}</p>
    {loading ? <p role="status">{text('Loading…', '正在读取…')}</p> : !loadFailed && <>
      <EmployeeEntityAccessSelection className="pos-accounts__scope-selection" items={scopes.map(scope => ({ entityId: scope.key, entityType: scope.owner.type, name: scope.name, selected: selected.includes(scope.key), employeeStatus: selected.includes(scope.key) && settings[scope.key]?.status === 'INACTIVE' ? 'disabled' : 'active', canUpdate: !!scope.context }))} selectedIds={selected} disabled={busy} onToggle={key => setSelected(values => values.includes(key) ? values.filter(value => value !== key) : [...values, key])} />
      {unavailable.length > 0 && <div className="pos-accounts__scope-unavailable"><p>{text('Unavailable POS catalogs are disabled. Their existing access remains unchanged.', '无法读取 POS 目录的项目暂不可选，其原有访问范围会保留。')}</p><Button variant="secondary" disabled={busy || changes.length > 0} onClick={() => setRevision(value => value + 1)}>{text('Reload catalogs', '重新读取目录')}</Button></div>}
      <small>{text('Select multiple groups and companies. Save the account to apply your selection.', '可选择多个集团与公司，点击保存账号后生效。')}</small>
    </>}
    {error && <p role="alert">{text('Could not load access. Please retry.', '读取访问范围失败，请重试。')}</p>}
    {loadFailed && <Button variant="secondary" disabled={busy} onClick={() => setRevision(value => value + 1)}>{text('Retry', '重试')}</Button>}
  </div>
}
