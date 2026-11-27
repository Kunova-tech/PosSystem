import { SearchField } from '@/components/ui/SearchField'
import { IconUsers } from '@/components/navigation/SidebarIcons'
import { McpCapabilities } from '../components/McpCapabilities'
import { fetchAgents } from '@/modules/ai/agents/services/agentService'
import { useSearchParams } from 'react-router-dom'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useCompanyStore } from '@/stores/companyStore'
import { Button } from '@/components/ui/Button'
import { IconButton } from '@/components/ui/IconButton'
import { IconClock, IconInfo, IconPencil, IconPlus, IconPower, IconRefresh, IconTrash } from '@/components/icons/Icons'
import { Popover } from '@/components/ui/Popover'
import { SettingsDrawer as Drawer } from '../components/SettingsDrawer'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { FlashToasts } from '@/components/ui/FlashToasts'
import { TablePanel } from '@/components/ui/TablePanel'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { SidebarSelect } from '@/components/navigation/SidebarSelect'
import { AiSettingsShell } from '../components/AiSettingsShell'
import { McpAccessDrawer, McpEditor, } from '../components/McpDrawers'
import { McpConnectionCheck } from '../components/McpConnectionCheck'
import { connectionStatusLabel } from '../services/connectionPresentation'
import { useDisabledSelection } from '../hooks/useDisabledSelection'
import type { McpServer, McpCapability, } from '../services/mcpService'
import type { McpServerBindings, } from '../services/mcpApiService'
import { fetchMcpServerActivity, fetchMcpServerBindings, fetchMcpServers, MCP_READ_ONLY, MCP_CONFIG_EDIT_ENABLED, MCP_OPERATIONS_ENABLED, fetchStoredMcpConfiguration, fetchStoredMcpServer, verifyStoredMcpServer, discoverStoredMcpTools, MCP_SERVER_STATE_ENABLED, setStoredMcpServerEnabled, MCP_TOOL_STATE_ENABLED, setStoredMcpToolEnabled, } from '../services/mcpApiService'
import { ApiError } from '@/services/httpClient'
import '@/modules/ai/shared/AiConsole.css'
import './AiSettingsPage.css'
import './ProvidersPage.css'
import './McpPage.css'

const date = (value: string | null) => value ? new Date(value).toLocaleString() : '—'
function Status({ status }: { status: string }) { return <span className={'console-status console-status--' + status}>{connectionStatusLabel(status)}</span> }
export function McpPage() { const companyId = useCompanyStore(s => s.companyId); return <McpWorkspace key={companyId} companyId={companyId} /> }
function McpWorkspace({ companyId }: { companyId: string }) {
  const [searchParams] = useSearchParams()
  const targetServer = searchParams.get('companyId') === companyId ? searchParams.get('serverId') : null
  const targetRef = useRef(targetServer); targetRef.current = targetServer
  const [servers, setServers] = useState<McpServer[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState<string | null>(null), [message, setMessage] = useState<string | null>(null), [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState(''), [status, setStatus] = useState('all'), [selectedId, setSelectedId] = useState(''), [editor, setEditor] = useState<{ server: McpServer | null } | null>(null), [drawer, setDrawer] = useState<'access' | 'activity' | null>(null), [busy, setBusy] = useState(false)
  const [checkingId, setCheckingId] = useState<string | null>(null), [checkErrors, setCheckErrors] = useState<Record<string, string>>({})
  const [pending, setPending] = useState<{
    server: McpServer
    tool?: McpCapability
    enabled: boolean
  } | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const actionLocked = useRef(false)
  const activeAction = useRef<typeof pending>(null)
  const [discoveringId, setDiscoveringId] = useState<string | null>(null)
  const working = useRef(false), mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => { let active = true; setLoading(true); setError(null); void fetchMcpServers(companyId).then(items => { if (active) { setServers(items); setSelectedId(items.find(item => item.id === targetRef.current)?.id ?? items[0]?.id ?? '') } }).catch(e => { if (active) { setServers([]); setSelectedId(''); setDrawer(null); setError(e instanceof Error ? e.message : 'Unable to load MCP servers.') } }).finally(() => { if (active) setLoading(false) }); return () => { active = false } }, [companyId, attempt])
  useEffect(() => { if (targetServer) { setSelectedId(targetServer); setQuery(''); setStatus('all'); setDrawer(null) } }, [targetServer])
  const filtered = useMemo(() => servers.filter(s => (status === 'all' || s.status === status) && s.name.toLowerCase().includes(query.trim().toLowerCase())), [servers, query, status])
  const selection = useDisabledSelection(filtered, filtered, status, query, companyId)
  const selected = filtered.find(s => s.id === selectedId) ?? filtered[0]
  const update = (saved: McpServer) => { if (!mounted.current || useCompanyStore.getState().companyId !== companyId || saved.companyId !== companyId) return; setServers(items => items.some(s => s.id === saved.id) ? items.map(s => s.id === saved.id ? saved : s) : [...items, saved]); setSelectedId(saved.id) }
  const isCurrentWorkspace = () => mounted.current && useCompanyStore.getState().companyId === companyId
  const [accessTarget, setAccessTarget] = useState<{
    server: McpServer
  } | null>(null)
  const accessTargetRef = useRef<typeof accessTarget>(null)
  function mergeConfiguration(fresh: McpServer, previous: McpServer): McpServer {
    return {
      ...fresh, capabilities: fresh.connectionRevision === previous.connectionRevision
        ? previous.capabilities : previous.capabilities.map(tool => ({ ...tool, enabled: false }))
    }
  }
  function setOperationError(serverId: string, text: string) {
    if (isCurrentWorkspace()) setCheckErrors(previous => ({ ...previous, [serverId]: text }))
  }
  async function runMcpOperation(server: McpServer, kind: 'verify' | 'discover') {
    if (!MCP_OPERATIONS_ENABLED || working.current || loading || editor || pending || !isCurrentWorkspace() || server.companyId !== companyId) return
    working.current = true; setBusy(true); setMessage(null)
    if (kind === 'verify') setCheckingId(server.id)
    else setDiscoveringId(server.id)
    setCheckErrors(previous => { const next = { ...previous }; delete next[server.id]; return next })
    let acknowledged = false
    try {
      const configuration = await fetchStoredMcpConfiguration(companyId, server.id)
      if (!isCurrentWorkspace()) return
      let current = mergeConfiguration(configuration, server)
      update(current)
      if (!Number.isSafeInteger(current.version) || current.version! < 0) throw new Error('Reload the MCP configuration before continuing.')
      if (kind === 'discover' && current.verificationStatus !== 'verified') throw new Error('Verify this connection before discovering tools.')
      if (kind === 'verify') {
        const result = await verifyStoredMcpServer(companyId, server.id, current.version!)
        if (!isCurrentWorkspace()) return
        if (result?.serverId !== server.id || !Number.isSafeInteger(result.version) || result.version <= current.version! || typeof result.verified !== 'boolean') throw new Error('Invalid MCP verification response. Reload the list.')
        acknowledged = true
        current = {
          ...current, version: result.version, verificationStatus: result.verified ? 'verified' : 'failed',
          status: current.status === 'disabled' ? 'disabled' : result.verified ? 'connected' : 'error'
        }
        update(current)
        if (!result.verified) setOperationError(server.id, 'Connection verification failed. Check the configuration.')
        const refreshed = await fetchStoredMcpConfiguration(companyId, server.id)
        if (!isCurrentWorkspace()) return
        update(mergeConfiguration(refreshed, current))
        if (result.verified && refreshed.verificationStatus === 'verified' && refreshed.connectionRevision === current.connectionRevision) setMessage('MCP connection verified.')
        else if (result.verified) setOperationError(server.id, 'The configuration changed after verification. Verify the current configuration before discovering tools.')
      } else {
        const result = await discoverStoredMcpTools(companyId, server.id, current.version!)
        if (!isCurrentWorkspace()) return
        if (result?.serverId !== server.id || !Number.isSafeInteger(result.version) || result.version <= current.version!
          || ![result.added, result.updated, result.unavailable].every(value => Number.isSafeInteger(value) && value >= 0)) throw new Error('Invalid MCP discovery response. Reload the list.')
        acknowledged = true
        update({ ...current, version: result.version })
        const refreshed = await fetchStoredMcpServer(companyId, server.id)
        if (!isCurrentWorkspace()) return
        update(refreshed); setMessage('MCP tool catalog refreshed.')
      }
    } catch (caught) {
      if (!isCurrentWorkspace()) return
      setOperationError(server.id, acknowledged
        ? 'The operation was saved, but reloading failed. Reload the list before continuing.'
        : caught instanceof ApiError && caught.status === 409
          ? 'The configuration changed. Reload the list before continuing.'
          : `${kind === 'discover' ? 'Tool discovery' : 'Verification'}: ${caught instanceof Error ? caught.message : 'Operation failed.'}`)
    } finally {
      working.current = false
      if (isCurrentWorkspace()) { setBusy(false); setCheckingId(null); setDiscoveringId(null) }
    }
  }

  async function confirm() {
    if (
      !pending
      || (pending.tool
        ? !MCP_TOOL_STATE_ENABLED
        : !MCP_SERVER_STATE_ENABLED)
      || pending !== activeAction.current
      || working.current
      || actionLocked.current
      || loading
      || editor
      || !isCurrentWorkspace()
      || pending.server.companyId !== companyId
    ) return

    const action = pending
    const server = action.server
    const tool = action.tool

    actionLocked.current = true
    working.current = true
    setBusy(true)
    setActionError(null)
    setMessage(null)

    let acknowledged = false

    try {
      // 工具操作不能退回使用 Server 版本。
      const version = tool ? tool.version : server.version

      if (!Number.isSafeInteger(version) || version! < 0) {
        throw new Error('Reload the configuration before continuing.')
      }

      if (tool) {
        if (!hasStoredToolIdentity(server, tool)) {
          throw new Error('Reload the tool catalog before continuing.')
        }

        if (action.enabled && !canEnableTool(server, tool)) {
          throw new Error('Enable and verify the Server, then refresh the tool catalog.')
        }
      } else if (
        action.enabled
        && server.verificationStatus !== 'verified'
      ) {
        throw new Error('Verify the current MCP connection before enabling.')
      }

      const result = tool
        ? await setStoredMcpToolEnabled(
          companyId,
          server.id,
          tool.id!,
          version!,
          action.enabled,
        )
        : await setStoredMcpServerEnabled(
          companyId,
          server.id,
          version!,
          action.enabled,
        )

      if (!isCurrentWorkspace()) return

      const expectedId = tool ? tool.id : server.id

      if (
        result?.id !== expectedId
        || !Number.isSafeInteger(result.version)
        || result.version < version!
        || (
          tool
          && (
            !('serverId' in result)
            || result.serverId !== server.id
          )
        )
      ) {
        throw new Error('Invalid MCP availability response.')
      }

      acknowledged = true

      if (tool) {
        update({
          ...server,
          capabilities: server.capabilities.map(item =>
            item.id === tool.id
              ? {
                ...item,
                version: result.version,
                configuredEnabled: action.enabled,
                enabled: action.enabled
                  && item.available === true
                  && item.discoveredConnectionRevision
                  === server.connectionRevision,
              }
              : item,
          ),
        })
      } else {
        update({
          ...server,
          version: result.version,
          status: action.enabled ? 'connected' : 'disabled',
        })
      }

      const refreshed = await fetchStoredMcpServer(
        companyId,
        server.id,
      )

      if (!isCurrentWorkspace()) return

      update(refreshed)
      activeAction.current = null
      setPending(null)
      setQuery('')
      setStatus('all')
      setMessage(
        tool ? 'MCP tool availability saved.' : 'MCP availability saved.',
      )
    } catch (caught) {
      if (!isCurrentWorkspace()) return

      setActionError(
        acknowledged
          ? 'Availability was saved, but reloading failed. Close this dialog to reload the list.'
          : caught instanceof ApiError && caught.status === 409
            ? 'The configuration changed or is not ready. Close this dialog to reload the list.'
            : `${caught instanceof Error
              ? caught.message
              : 'Unable to update availability.'
            } Close this dialog to reload the list.`,
      )
    } finally {
      working.current = false

      if (isCurrentWorkspace()) setBusy(false)
    }
  }

  function hasStoredToolIdentity(
    server: McpServer,
    tool: McpCapability,
  ) {
    return server.dataSource === 'database'
      && typeof tool.id === 'string'
      && /^[A-Za-z0-9_-]{1,36}$/.test(tool.id)
      && tool.companyId === server.companyId
      && tool.serverId === server.id
      && Number.isSafeInteger(tool.version)
      && tool.version! >= 0
      && typeof tool.configuredEnabled === 'boolean'
  }

  function canEnableTool(
    server: McpServer,
    tool: McpCapability,
  ) {
    return hasStoredToolIdentity(server, tool)
      && server.status !== 'disabled'
      && server.verificationStatus === 'verified'
      && tool.available === true
      && tool.discoveredConnectionRevision === server.connectionRevision
  }

  function openServerAgents(
    server: McpServer,
  ) {
    if (
      working.current
      || busy
      || loading
      || editor
      || pending
      || accessTargetRef.current
      || !isCurrentWorkspace()
      || server.companyId !== companyId
    ) {
      return
    }

    const target = {
      server: { ...server },
    }

    accessTargetRef.current = target
    setAccessTarget(target)

    // 抽屉打开期间，阻止页面其他写入操作。
    working.current = true
    setBusy(true)
    setMessage(null)
    setDrawer(null)
  }

  function closeServerAgents() {
    if (!accessTargetRef.current || !isCurrentWorkspace()) return

    accessTargetRef.current = null
    setAccessTarget(null)
    working.current = false
    setBusy(false)

    // 关闭后重新读取，确保409后的下次打开使用新版本。
    setAttempt(value => value + 1)
  }

  function finishServerAgents(
    target: NonNullable<typeof accessTarget>,
    saved: McpServerBindings,
  ) {
    if (
      !isCurrentWorkspace()
      || accessTargetRef.current !== target
      || target.server.companyId !== companyId
    ) {
      return
    }

    if (saved.serverId !== target.server.id) return
    closeServerAgents()
    setMessage('Agent assignments saved.')
  }

  function requestTool(
    server: McpServer,
    tool: McpCapability,
  ) {
    if (
      !MCP_TOOL_STATE_ENABLED
      || working.current
      || busy
      || loading
      || editor
      || pending
      || !isCurrentWorkspace()
      || server.companyId !== companyId
      || !hasStoredToolIdentity(server, tool)
    ) return

    const enabled = !tool.configuredEnabled

    if (enabled && !canEnableTool(server, tool)) return

    const action = { server, tool, enabled }

    actionLocked.current = false
    activeAction.current = action
    setActionError(null)
    setPending(action)
  }

  function request(kind: 'toggle' | 'delete', ids: string[]) {
    // Unsupported deletion remains blocked independently of the availability switch.
    if (kind !== 'toggle' || !MCP_SERVER_STATE_ENABLED || working.current || busy || loading || editor || pending
      || !isCurrentWorkspace() || ids.length !== 1) return
    const server = servers.find(item => item.id === ids[0])
    if (!server || server.companyId !== companyId) return
    const action = { server, enabled: server.status === 'disabled' }
    actionLocked.current = false
    activeAction.current = action
    setActionError(null); setPending(action)
  }
  const [assignedNames, setAssignedNames] = useState<string[]>([])
  const [assignmentStatus, setAssignmentStatus] = useState('')
  useEffect(() => {
    let active = true
    setAssignedNames(selected?.dataSource === 'database' ? [] : selected?.agents ?? [])
    setAssignmentStatus('No Agents assigned to this Server.')
    if (selected?.dataSource === 'database') {
      setAssignmentStatus('Loading Agent assignments…')
      void Promise.all([
        fetchMcpServerBindings(companyId, selected.id), fetchAgents(companyId),
      ]).then(([bindings, agents]) => {
        if (!active) return
        const byId = new Map(agents.items.filter(agent => agent.companyId === companyId)
          .map(agent => [agent.id, agent.name]))
        setAssignedNames(bindings.agentIds.map(id => byId.get(id) ?? id))
        setAssignmentStatus('No Agents assigned to this Server.')
      }).catch(() => {
        if (active) setAssignmentStatus('Unable to load Agent assignments.')
      })
    }
    return () => { active = false }
  }, [companyId, selected])

  return <AiSettingsShell><FlashToasts message={message} onClearMessage={() => setMessage(null)} /><div className="ai-mcp-page"><TablePanel>
    <TableToolbar search={<SearchField aria-label="Search MCP servers" placeholder="Search servers…" value={query} onChange={e => setQuery(e.target.value)} />} filters={<SidebarSelect id="mcp-status-filter" label="Status" hideLabel value={status} options={[{ value: 'all', label: 'All status' }, { value: 'connected', label: 'Connected' }, { value: 'error', label: 'Error' }, { value: 'not_verified', label: 'Not verified' }, { value: 'disabled', label: 'Disabled' }]} onChange={setStatus} />} actions={<>{selection.selected.length ? <Button variant="danger" disabled={busy || MCP_READ_ONLY} onClick={() => request('delete', selection.selected.map(s => s.id))}><IconTrash />Remove ({selection.selected.length})</Button> : null}<Button disabled={busy || loading || !!pending || !companyId || !MCP_CONFIG_EDIT_ENABLED} onClick={() => setEditor({ server: null })}><IconPlus />Add MCP</Button></>} />
    {error ? <div className="ai-mcp-notice" role="alert">{error}<Button variant="secondary" disabled={busy} onClick={() => setAttempt(v => v + 1)}>Retry</Button></div> : null}
    <div className="ai-mcp-workspace">
      <aside className="ai-mcp-list-column" aria-label="MCP servers">
        {selection.enabled ? <label className="ai-provider-select-all"><input type="checkbox" ref={selection.selectAllRef} checked={selection.allSelected} disabled={busy || MCP_READ_ONLY || !selection.hasSelectablePage} onChange={e => selection.togglePage(e.target.checked)} />Select all results</label> : null}
        <div className="ai-provider-list">{loading ? <p role="status">Loading MCP servers…</p> : filtered.map(s => <div key={s.id} className={'ai-provider-card' + (selected?.id === s.id ? ' is-selected' : '')}>{selection.enabled ? <input type="checkbox" aria-label={'Select ' + s.name} checked={selection.ids.includes(s.id)} disabled={busy || MCP_READ_ONLY} onChange={e => selection.toggle(s.id, e.target.checked)} /> : null}<button className="ai-provider-card-select" disabled={!!accessTarget} aria-pressed={selected?.id === s.id} onClick={() => { if (accessTargetRef.current) return; setSelectedId(s.id); setDrawer(null) }}><span className="ai-mcp-mark" aria-hidden="true">{s.name.slice(0, 2).toUpperCase()}</span><span className="ai-provider-card-name"><strong>{s.name}</strong><small>{s.auth} · {s.capabilities.length} capabilities</small><Status status={s.status} /></span><span className="ai-provider-card-chevron" aria-hidden="true">›</span></button></div>)}{!loading && !filtered.length ? <p>No matching servers.</p> : null}</div>
      </aside>
      {selected ? <section className="ai-mcp-detail" aria-label={selected.name}>
        <header className="ai-mcp-identity"><span className="ai-mcp-mark" aria-hidden="true">{selected.name.slice(0, 2).toUpperCase()}</span><div className="ai-mcp-name-group"><h2 title={selected.name}>{selected.name}</h2><Popover variant="info" label={'Connection details for ' + selected.name} trigger={<IconInfo />}><p>{selected.description}</p><dl className="ai-mcp-info"><dt>Server URL</dt><dd>{selected.url}</dd><dt>Authentication</dt><dd>{selected.auth}</dd><dt>Last checked</dt><dd>{date(selected.checkedAt)}</dd><dt>Last connected</dt><dd>{date(selected.connectedAt)}</dd><dt>Mode</dt><dd>Local backend · configuration editing</dd><dt>Permissions · Read only</dt><dd>{selected.permissions.join(' · ') || 'Permissions are not connected yet.'}</dd></dl></Popover></div>
          <div className="ai-mcp-actions"><Status status={selected.status} /><IconButton label="Edit MCP" disabled={busy || loading || !!pending || !MCP_CONFIG_EDIT_ENABLED} onClick={() => setEditor({ server: selected })}><IconPencil /></IconButton><IconButton label={selected.status === 'disabled' ? 'Enable MCP' : 'Disable MCP'} disabled={busy || loading || !!editor || !!pending || !MCP_SERVER_STATE_ENABLED} onClick={() => request('toggle', [selected.id])}><IconPower /></IconButton></div>
        </header>
        <dl className="ai-mcp-health"><div><dt>Status</dt><dd>{connectionStatusLabel(selected.status)}</dd></div><div><dt>Latency</dt><dd>{selected.latency === null ? '—' : selected.latency + ' ms'}</dd></div><div><dt>Errors</dt><dd>{selected.dataSource === 'database' || selected.status === 'disabled' || selected.status === 'not_verified' ? '—' : selected.errors}</dd></div><div><dt>Capabilities</dt><dd>{selected.capabilities.length}</dd></div></dl>
        <McpConnectionCheck key={selected.id} server={selected} busy={busy || loading || !!editor || !!pending} checking={checkingId === selected.id} error={checkErrors[selected.id]} operationsEnabled={MCP_OPERATIONS_ENABLED} onCheck={() => void runMcpOperation(selected, 'verify')} />
        <p className="ai-mcp-muted">{selected.status === 'disabled' ? 'This connection is disabled. Saved configuration and tools remain visible.' : 'Showing saved MCP configuration and tool definitions.'}</p>
        <div className="ai-mcp-detail-grid">
          <McpCapabilities key={companyId + ':' + selected.id} capabilities={selected.capabilities} disabledServer={selected.status === 'disabled'} refresh={<IconButton label={discoveringId === selected.id ? 'Discovering tools' : 'Refresh capabilities'} disabled={busy || loading || !!editor || !!pending || !MCP_OPERATIONS_ENABLED || selected.verificationStatus !== 'verified'} onClick={() => void runMcpOperation(selected, 'discover')}><IconRefresh /></IconButton>} controls={cap => (

            <IconButton label={`${cap.configuredEnabled ? 'Disable' : 'Enable'} ${cap.name}`} disabled={busy || loading || !!editor || !!pending || !MCP_TOOL_STATE_ENABLED || !hasStoredToolIdentity(selected, cap) || (cap.configuredEnabled !== true && !canEnableTool(selected, cap))} onClick={() => requestTool(selected, cap)}><IconPower /></IconButton>
          )} />
          <section className="ai-mcp-card ai-mcp-responsive-card"><header><h3>Assigned Agents</h3><span className="ai-mcp-header-actions"><Button className="ai-mcp-header-text" variant="secondary" disabled={busy || !MCP_CONFIG_EDIT_ENABLED || selected.dataSource !== 'database'} onClick={() => openServerAgents(selected)}>Manage agents</Button><span className="ai-mcp-header-icon"><IconButton label="Manage agents" disabled={busy || !MCP_CONFIG_EDIT_ENABLED || selected.dataSource !== 'database'} onClick={() => openServerAgents(selected)}><IconUsers /></IconButton></span></span></header><div className="ai-mcp-card-body ai-mcp-access-summary">
            <section aria-label="Assigned agents"><div className="ai-mcp-agents-grid">{assignedNames.map((name, index) => <div className="ai-mcp-agent" key={index}><span className="ai-mcp-avatar" aria-hidden="true">{name.split(/\s+/).slice(0, 2).map(part => part[0]).join('')}</span><span>{name}</span></div>)}</div>{!assignedNames.length ? <p className="ai-mcp-muted">{assignmentStatus}</p> : null}</section>
          </div></section>
          <section className="ai-mcp-card ai-mcp-responsive-card"><header><h3>Recent Activity</h3><span className="ai-mcp-header-actions"><Button className="ai-mcp-header-text" variant="secondary" onClick={() => setDrawer('activity')}>View recent</Button><span className="ai-mcp-header-icon"><IconButton label="View recent" onClick={() => setDrawer('activity')}><IconClock /></IconButton></span></span></header><div className="ai-mcp-card-body"><McpActivity key={selected.id} server={selected} limit={5} /></div></section>
        </div>
      </section> : <div className="ai-mcp-empty">{loading ? 'Loading connection details…' : 'Select or add an MCP server.'}</div>}
    </div>
  </TablePanel></div>
    {MCP_CONFIG_EDIT_ENABLED && editor ? <McpEditor key={editor.server?.id ?? 'new'} companyId={companyId} server={editor.server} onClose={() => setEditor(null)} onSaved={saved => { if (!mounted.current || useCompanyStore.getState().companyId !== companyId || saved.companyId !== companyId) return; update(saved); setQuery(''); setStatus('all'); setEditor(null); setMessage('MCP configuration saved.') }} /> : null}
    {accessTarget ? <McpAccessDrawer
      key={[companyId, accessTarget.server.id].join(':')}
      server={accessTarget.server}
      onClose={() => { if (accessTargetRef.current === accessTarget) closeServerAgents() }}
      onSaved={saved => finishServerAgents(accessTarget, saved)}
    /> : null}
    <Drawer open={drawer === 'activity' && !!selected} title="Recent Activity" closeLabel="Close activity" onClose={() => setDrawer(null)}>{selected ? <McpActivity key={selected.id} server={selected} /> : null}</Drawer>
    <ConfirmDialog open={!!pending && (pending.tool ? MCP_TOOL_STATE_ENABLED : MCP_SERVER_STATE_ENABLED)}
      title={pending?.tool
        ? `${pending.enabled ? 'Enable' : 'Disable'} MCP tool?`
        : pending?.enabled ? 'Enable MCP connection?' : 'Disable MCP connection?'}
      description={pending?.tool
        ? `${pending.enabled ? 'Enable' : 'Disable'} ${pending.tool.name}. Agent assignments will be retained.`
        : pending?.enabled
          ? 'Enable this verified connection. Individual tools and Agent authorization still apply.'
          : 'Disable this connection. Configuration, tool definitions and Agent assignments will be retained.'}
      confirmLabel={pending?.enabled ? 'Enable' : 'Disable'} cancelLabel="Cancel" busy={busy} error={actionError}
      confirmDisabled={!!actionError || (!!pending?.enabled && (pending.tool
        ? !canEnableTool(pending.server, pending.tool)
        : pending.server.verificationStatus !== 'verified'))}
      onConfirm={() => confirm()}
      onCancel={() => {
        if (busy || working.current || !isCurrentWorkspace()) return
        actionLocked.current = true; activeAction.current = null; setPending(null)
        if (actionError) { setActionError(null); setAttempt(value => value + 1) }
      }} />
  </AiSettingsShell>
}
function McpActivity({ server, limit }: { server: McpServer; limit?: number }) {
  const [events, setEvents] = useState<McpServer['activity']>([])
  const [status, setStatus] = useState('Loading activity…')
  useEffect(() => {
    if (server.dataSource !== 'database') return
    let active = true
    setEvents([])
    setStatus('Loading activity…')
    void fetchMcpServerActivity(server.companyId, server.id).then(items => {
      if (!active) return
      setEvents(items)
      setStatus('No activity recorded yet.')
    }).catch(() => {
      if (active) setStatus('Unable to load Server activity.')
    })
    return () => { active = false }
  }, [server])
  const activity = server.dataSource === 'database' ? events : server.activity
  return activity.length
    ? <ul className="ai-mcp-activity">{activity.slice(0, limit).map(event =>
      <li key={event.id}><span>{event.message}</span><time dateTime={event.time}>{date(event.time)}</time></li>)}</ul>
    : <p className="ai-mcp-muted">{server.dataSource === 'database' ? status : 'No activity recorded yet.'}</p>
}
