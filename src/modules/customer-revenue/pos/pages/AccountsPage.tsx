import { StatusButton } from '@/components/ui/StatusButton'
import { AccountAccessFields } from '../components/AccountAccessFields'
import { fetchAccounts, fetchAccountGrants, saveAccount, deleteAccount, type Account, type AccountGrant, type AccountGrantChange } from '../services/accountService'
import type { PosCatalogContext } from '../services/posCatalogService'
import { ApiError } from '@/services/httpClient'
import { useCompanyStore } from '@/stores/companyStore'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { DataTable } from '@/components/ui/DataTable'
import { TablePanel } from '@/components/ui/TablePanel'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { TablePagination } from '@/components/ui/TablePagination'
import { useTablePagination } from '@/components/ui/useTablePagination'
import { SearchField } from '@/components/ui/SearchField'
import { TextField } from '@/components/ui/TextField'
import { FormField } from '@/components/ui/FormField'
import { SelectField } from '@/components/ui/SelectField'
import { ColumnFilter } from '@/components/ui/ColumnFilter'
import { Popover } from '@/components/ui/Popover'
import { GlassFormDialog } from '@/components/ui/GlassFormDialog'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { IconPlus, IconPencil, IconTrash, IconEye } from '@/components/icons/Icons'
import { IconBuilding } from '@/components/navigation/SidebarIcons'
import { usePosCatalog } from '../hooks/usePosCatalog'
import { fetchPosCatalog, posOwnerKey } from '../services/posCatalogService'
import { PosDirectoryState } from '../components/PosDirectoryState'
import './CategoriesPage.css'
import './PosDirectory.css'
import './AccountsPage.css'
import '@/modules/core/identity/pages/UsersDirectoryDesign.css'

const blank = { username: '', name: '', status: 'ACTIVE' as Account['status'], note: '' }

export function AccountsPage() {
  const { catalog, loading, error, retry } = usePosCatalog()
  const { t } = useTranslation()
  if (loading) return <PosDirectoryState message={t('pos.loadingPosCatalog')} />
  if (error) return <PosDirectoryState message={t('pos.couldNotLoadPosCatalog')} error onRetry={retry} />
  if (!catalog) return <p>{t('pos.selectCompanyOrGroup')}</p>
  return <AccountDirectory key={posOwnerKey(catalog) + ':' + catalog.catalogId} catalog={catalog} />
}

function AccountDirectory({ catalog }: { catalog: PosCatalogContext }) {
  const { i18n, t } = useTranslation()
  const text = (en: string, zh: string) => i18n.language.startsWith('zh') ? zh : en
  const companies = useCompanyStore(state => state.companies)
  const groups = useCompanyStore(state => state.groups)
  const ownerName = catalog.type === 'company' ? companies.find(company => company.value === catalog.id)?.label : groups.find(group => group.id.replace(/^group-/, '') === catalog.id)?.name
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [reload, setReload] = useState(0)
  const [busy, setBusy] = useState(false)
  const writeBusy = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setLoadError(false)
    fetchAccounts(catalog, controller.signal).then(rows => {
      if (!controller.signal.aborted) { setAccounts(rows) }
    }).catch(() => { if (!controller.signal.aborted) setLoadError(true) }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [catalog, reload])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [grantsByAccount, setGrantsByAccount] = useState<Record<number, AccountGrant[]>>({})
  const [scopeNames, setScopeNames] = useState<Record<number, string>>({})
  useEffect(() => {
    const controller = new AbortController()
    const scopes = [
      ...companies.map(company => ({ type: 'company' as const, id: company.value, name: company.label })),
      ...groups.map(group => ({ type: 'group' as const, id: group.id.replace(/^group-/, ''), name: t('users.inviteGroupOption', { name: group.name }) })),
    ]
    void Promise.allSettled(scopes.map(async scope => {
      const context = await fetchPosCatalog(scope, controller.signal)
      return [context.catalogId, scope.name] as const
    })).then(results => {
      if (!controller.signal.aborted) setScopeNames(Object.fromEntries(results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])))
    })
    return () => controller.abort()
  }, [companies, groups, t])
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [editing, setEditing] = useState<Account | null>(null)
  const [open, setOpen] = useState(false)
  const [grantChanges, setGrantChanges] = useState<AccountGrantChange[]>([])
  const [accessReady, setAccessReady] = useState(false)
  const [viewing, setViewing] = useState<Account | null>(null)
  const [deleting, setDeleting] = useState<Account | null>(null)
  const [draft, setDraft] = useState(blank)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const visible = useMemo(() => accounts.filter(account => (status === 'all' || account.status === status) && [account.username, account.name, account.note].join(' ').toLowerCase().includes(query.trim().toLowerCase())), [accounts, status, query])
  const pages = useTablePagination(visible, loading, query + ':' + status)
  const visibleAccountIds = pages.rows.map(account => account.id).join(',')
  useEffect(() => {
    if (!visibleAccountIds || loading) return
    const controller = new AbortController()
    for (const id of visibleAccountIds.split(',').map(Number)) {
      void fetchAccountGrants(catalog, id, controller.signal).then(grants => {
        if (!controller.signal.aborted) setGrantsByAccount(current => ({ ...current, [id]: grants }))
      }).catch(() => {})
    }
    return () => controller.abort()
  }, [catalog, visibleAccountIds, loading, reload])
  function companyAccess(account: Account) {
    const currentName = scopeNames[catalog.catalogId] ?? ownerName ?? catalog.id
    const extraScopes = (grantsByAccount[account.id] ?? []).filter(grant => grant.catalogId !== catalog.catalogId && scopeNames[grant.catalogId])
    const accessLabel = t('users.entityAccessTitle')
    return <div className="directory-design-companies"><span>{currentName}</span>
      {extraScopes.length > 0 && <Popover label={accessLabel} trigger={<>+{extraScopes.length}</>}>
        <header className="directory-company-popover__header"><h2>{accessLabel}</h2><span>{extraScopes.length + 1}</span></header>
        <ul className="directory-company-popover__list" tabIndex={0} aria-label={accessLabel}>
          {extraScopes.map(grant => <li key={grant.catalogId}><IconBuilding aria-hidden="true" /><span>{scopeNames[grant.catalogId]}</span></li>)}
        </ul>
      </Popover>}
    </div>
  }
  const statusText = (value: string) => value === 'ACTIVE' ? text('Active', '启用') : text('Inactive', '停用')
  function close() { setOpen(false); setPassword(''); setConfirmation(''); setError('') }
  function edit(account?: Account) {
    setGrantChanges([]); setAccessReady(false)
    setEditing(account ?? null)
    setDraft(account ? { username: account.username, name: account.name, status: account.status, note: account.note } : blank)
    setPassword(''); setConfirmation(''); setError(''); setOpen(true)
  }
  async function save() {
    if (writeBusy.current || !accessReady) return
    const username = draft.username.trim(), name = draft.name.trim()
    if (!username || !name) { setError(text('Enter a username and display name.', '请输入用户名和显示名称。')); return }
    if (accounts.some(account => account.id !== editing?.id && account.username.toLowerCase() === username.toLowerCase())) { setError(text('Username already exists.', '用户名已存在。')); return }
    if ((!editing || password) && password.length < 8) { setError(text('Use a password of at least 8 characters.', '密码至少需要 8 个字符。')); return }
    if (password !== confirmation) { setError(text('Passwords do not match.', '两次输入的密码不一致。')); return }
    if (new TextEncoder().encode(password).length > 72) { setError(text('Password exceeds 72 UTF-8 bytes.', '密码最多为 72 个 UTF-8 字节。')); return }
    writeBusy.current = true; setBusy(true)
    try {
    const next = await saveAccount(catalog, { ...draft, username, name, password: password || undefined, grantChanges }, editing?.id)
    setAccounts(current => editing ? current.map(account => account.id === editing.id ? next : account) : [...current, next])
    setReload(value => value + 1)
    close(); setNotice(text('Account saved.', '账号已保存。'))
    } catch (failure) { setError(failure instanceof ApiError && failure.status === 409 ? text('Username already exists.', '用户名已存在。') : text('Could not save account.', '保存失败，请重试。')) }
    finally { writeBusy.current = false; setBusy(false) }
  }
  async function toggle(account: Account) {
    if (writeBusy.current) return
    writeBusy.current = true; setBusy(true)
    try { const saved = await saveAccount(catalog, { ...account, status: account.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }, account.id); setAccounts(current => current.map(row => row.id === saved.id ? saved : row)) }
    catch { setNotice(text('Could not update status.', '无法修改状态。')) }
    finally { writeBusy.current = false; setBusy(false) }
  }
  async function remove() {
    if (!deleting || writeBusy.current) return
    writeBusy.current = true; setBusy(true)
    try { await deleteAccount(catalog, deleting.id); setAccounts(current => current.filter(account => account.id !== deleting.id)); setDeleting(null) }
    catch { setNotice(text('Could not delete account.', '删除失败，请重试。')) }
    finally { writeBusy.current = false; setBusy(false) }
  }
  if (loading) return <main className="pos-categories pos-accounts"><PosDirectoryState message={text('Loading accounts…', '正在加载账号…')} /></main>
  if (loadError) return <main className="pos-categories pos-accounts"><PosDirectoryState message={text('Could not load accounts.', '无法加载账号。')} error onRetry={() => setReload(value => value + 1)} /></main>
  return <main className="pos-categories pos-accounts">
    <TablePanel className="pos-categories__panel">
      <TableToolbar search={<SearchField aria-label={text('Search accounts', '搜索账号')} placeholder={text('Username or display name…', '搜索用户名或显示名称…')} value={query} onChange={event => setQuery(event.target.value)} />} actions={<><Button disabled={busy} onClick={() => edit()}><IconPlus />{text('Add account', '新增账号')}</Button></>} />
      {/* <p className="pos-accounts__preview-note">{text('Owner: ', '所属：') + (catalog.type === 'company' ? text('Company · ', '公司 · ') : text('Group · ', '群组 · ')) + (ownerName ?? catalog.id)}</p> */}
      <DataTable className="pos-categories__table-wrap" tableClassName="pos-categories__table" scrollRef={pages.tableRef} ariaLabel={text('Accounts', '账号')} afterTable={!visible.length && <div className="pos-categories__empty">{accounts.length ? text('No matching accounts.', '没有符合条件的账号。') : text('No accounts yet. Add your first account.', '暂无账号，点击“新增账号”开始。')}</div>}>
        <thead><tr><th>{text('Username', '用户名')}</th><th>{text('Display name', '显示名称')}</th><th>{text('Company', '公司')}</th><th>{text('Note', '备注')}</th><th><span className="ui-column-heading">{text('Status', '状态')}<ColumnFilter id="pos-account-status" label={text('Status', '状态')} value={status} onChange={setStatus} options={[{ value: 'all', label: text('All', '全部') }, { value: 'ACTIVE', label: statusText('ACTIVE') }, { value: 'INACTIVE', label: statusText('INACTIVE') }]} /></span></th><th className="pos-accounts__actions-heading">{text('Actions', '操作')}</th></tr></thead>
        <tbody>{pages.rows.map(account => <tr key={account.id}><td><strong>{account.username}</strong></td><td>{account.name}</td><td>{companyAccess(account)}</td><td>{account.note || '—'}</td><td className="identity-table__status"><StatusButton active={account.status === 'ACTIVE'} aria-label={text('Toggle status for ', '切换账号状态：') + account.username} disabled={busy} onClick={() => void toggle(account)}>{statusText(account.status)}</StatusButton></td><td><div className="pos-accounts__actions"><Button variant="secondary" size="icon" aria-label={text('View ', '查看 ') + account.username} onClick={() => setViewing(account)}><IconEye /></Button><Button variant="secondary" size="icon" aria-label={text('Edit ', '编辑 ') + account.username} onClick={() => edit(account)}><IconPencil /></Button>{account.status === 'INACTIVE' && <Button variant="danger" size="icon" aria-label={text('Remove company access for ', '移除公司权限：') + account.username} onClick={() => setDeleting(account)}><IconTrash /></Button>}</div></td></tr>)}</tbody>
      </DataTable>
      <span role="status" className="pos-accounts__notice">{notice}</span>
      <div className="pos-pagination"><TablePagination id="pos-accounts-pagination" {...pages.pagination} pagesLabel={text('Accounts', '账号')} menuPortal /></div>
    </TablePanel>
    <GlassFormDialog open={open} className="pos-accounts__grant-dialog" confirmDisabled={!accessReady} title={editing ? text('Edit account', '编辑账号') : text('Add account', '新增账号')} busy={busy} confirmLabel={text('Save', '保存')} cancelLabel={text('Cancel', '取消')} onConfirm={save} onCancel={close} error={error} description={<form id="pos-account-form" className="pos-accounts__form" onSubmit={event => { event.preventDefault(); save() }}>
      <FormField label={text('Username', '用户名')} htmlFor="pos-account-username"><TextField id="pos-account-username" autoComplete="off" maxLength={80} value={draft.username} onChange={event => setDraft(current => ({ ...current, username: event.target.value }))} /></FormField>
      <FormField label={text('Display name', '显示名称')} htmlFor="pos-account-name"><TextField id="pos-account-name" maxLength={80} value={draft.name} onChange={event => setDraft(current => ({ ...current, name: event.target.value }))} /></FormField>
      <FormField label={editing ? text('New password (optional)', '新密码（可留空）') : text('Password', '密码')} hint={editing ? text('Leave blank to keep the current password.', '留空则不修改密码。') : text('At least 8 characters, up to 72 UTF-8 bytes.', '至少 8 个字符，最多 72 个 UTF-8 字节。')} htmlFor="pos-account-password"><TextField id="pos-account-password" type="password" autoComplete="new-password" maxLength={128} value={password} onChange={event => setPassword(event.target.value)} /></FormField>
      <FormField label={text('Confirm password', '确认密码')} htmlFor="pos-account-confirm"><TextField id="pos-account-confirm" type="password" autoComplete="new-password" maxLength={128} value={confirmation} onChange={event => setConfirmation(event.target.value)} /></FormField>
      <FormField label={text('Account status', '账号状态')} htmlFor="pos-account-status-field"><SelectField id="pos-account-status-field" label={text('Status', '状态')} value={draft.status} options={['ACTIVE', 'INACTIVE'].map(value => ({ value, label: statusText(value) }))} onChange={value => setDraft(current => ({ ...current, status: value as Account['status'] }))} /></FormField>
      <FormField className="pos-accounts__wide" label={text('Note', '备注')} htmlFor="pos-account-note"><TextField id="pos-account-note" maxLength={500} value={draft.note} onChange={event => setDraft(current => ({ ...current, note: event.target.value }))} /></FormField>
      {open && <AccountAccessFields key={editing?.id ?? "new"} account={editing} catalog={catalog} busy={busy} onChange={setGrantChanges} onReady={setAccessReady} />}
    </form>} />
    <GlassFormDialog open={!!viewing} title={text('Account details', '账号详情')} hideConfirm onConfirm={() => {}} onCancel={() => setViewing(null)} cancelLabel={text('Close', '关闭')} description={viewing && <dl className="pos-accounts__details"><dt>{text('Username', '用户名')}</dt><dd>{viewing.username}</dd><dt>{text('Display name', '显示名称')}</dt><dd>{viewing.name}</dd><dt>{text('Status', '状态')}</dt><dd>{statusText(viewing.status)}</dd><dt>{text('Note', '备注')}</dt><dd>{viewing.note || '—'}</dd></dl>} />
    <ConfirmDialog open={!!deleting} title={text('Remove company/group access', '移除此公司／群组权限')} description={text('Remove this account from the current company/group. Its identity and other company permissions remain: ', '将账号移出当前公司／群组，保留共享账号及其他公司的权限：') + (deleting?.username ?? '')} confirmLabel={text('Delete', '删除')} cancelLabel={text('Cancel', '取消')} onCancel={() => setDeleting(null)} busy={busy} onConfirm={remove} />
  </main>
}

