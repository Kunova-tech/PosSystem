import { SearchField } from '@/components/ui/SearchField'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { SettingsDrawer as Drawer } from './SettingsDrawer'
import { SettingsEditor, SettingsEditorSection } from './SettingsEditor'
import { IconSettings, IconShieldCheck, IconSpark } from '@/components/icons/Icons'
import { Button } from '@/components/ui/Button'
import { FormField } from '@/components/ui/FormField'
import { TextField } from '@/components/ui/TextField'
import { SidebarSelect } from '@/components/navigation/SidebarSelect'
import { AgentAssignmentChoice } from '@/modules/ai/shared/AgentAssignmentChoice'
import { fetchAgents } from '@/modules/ai/agents/services/agentService'
import type {
  McpServer,
} from '../services/mcpService'
import type {
  AgentListItem,
} from '@/modules/ai/agents/types/agent'
import {
  createStoredMcpServer,
  updateStoredMcpServer,
  fetchStoredMcpServer,
  fetchMcpServerBindings,
  saveMcpServerBindings,
  type McpServerBindings,
} from '../services/mcpApiService'
import { ApiError } from '@/services/httpClient'
import { useCompanyStore } from '@/stores/companyStore'

export function McpEditor({ companyId, server, onClose, onSaved }: { companyId: string; server: McpServer | null; onClose: () => void; onSaved: (server: McpServer) => void }) {
  const [name, setName] = useState(server?.name ?? ''), [url, setUrl] = useState(server?.url ?? ''), [auth, setAuth] = useState<McpServer['auth']>(server?.auth ?? 'None')
  const [secret, setSecret] = useState(''), [description, setDescription] = useState(server?.description ?? '')
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [selectOpen, setSelectOpen] = useState(false)
  const [savedToDatabase, setSavedToDatabase] = useState(false)
  const submitting = useRef(false)
  // The ref closes the duplicate-submit window before React renders the saved state.
  const committed = useRef(false), mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const isCurrentCompany = () => mounted.current && useCompanyStore.getState().companyId === companyId
  const locked = busy || savedToDatabase
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (submitting.current || committed.current || !isCurrentCompany()) return
    submitting.current = true; setBusy(true); setError(null)
    try {
      if (server && server.companyId !== companyId) throw new Error('This MCP server belongs to another company.')
      if (auth !== 'None' && auth !== 'API Key') throw new Error('Choose None or API Key authentication.')
      if (auth === 'API Key' && (!server || server.auth !== 'API Key') && !secret.trim()) throw new Error('API Key is required.')
      if (!name.trim()) throw new Error('Server name is required.')
      if (server && (!Number.isSafeInteger(server.version) || server.version! < 0)) throw new Error('Reload the MCP server before editing.')
      const input = { name: name.trim(), description, endpointUrl: url.trim(), authType: auth === 'None' ? 'none' as const : 'api_key' as const, apiKey: auth === 'None' ? '' : secret, timeoutSeconds: server?.timeoutSeconds ?? 30 }
      const saved = server
        ? await updateStoredMcpServer(companyId, server.id, server.version!, input)
        : await createStoredMcpServer(companyId, input)
      committed.current = true
      if (!isCurrentCompany()) return
      setSavedToDatabase(true); setSecret('')
      const refreshed = await fetchStoredMcpServer(companyId, saved.id)
      if (isCurrentCompany()) onSaved(refreshed)
    } catch (caught) {
      if (!isCurrentCompany()) return
      setError(committed.current
        ? 'Configuration was saved, but reloading failed. Close this form and reload the list before editing again.'
        : caught instanceof ApiError && caught.status === 409
          ? 'This configuration has changed. Close this form, reload the list and edit again.'
          : caught instanceof Error ? caught.message : 'Unable to save MCP server.')
    } finally {
      submitting.current = false
      if (isCurrentCompany()) setBusy(false)
    }
  }
  return <SettingsEditor open title={server ? 'Edit MCP Server' : 'Add MCP Server'} description="Save MCP connection configuration. Verification and tool discovery are separate actions." closeLabel="Close MCP editor" onClose={onClose} busy={busy} footer={<><Button type="submit" form="mcp-editor" disabled={locked}>{busy ? 'Saving…' : 'Save'}</Button><Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button></>}>
    <form id="mcp-editor" className="ai-settings-form" onSubmit={event => void submit(event)} onKeyDownCapture={event => { if (event.key === 'Escape' && selectOpen) { event.preventDefault(); event.stopPropagation(); setSelectOpen(false) } }}>
      <SettingsEditorSection title="Basic Information" icon={<IconSpark />}>
        <FormField label="Server name" htmlFor="mcp-name"><TextField id="mcp-name" value={name} onChange={e => setName(e.target.value)} required disabled={locked} autoFocus /></FormField>
        <FormField label="Description" htmlFor="mcp-description"><TextField id="mcp-description" value={description} onChange={e => setDescription(e.target.value)} disabled={locked} /></FormField>
      </SettingsEditorSection>
      <SettingsEditorSection title="Connection" icon={<IconSettings />}>
        <FormField label="Server URL" htmlFor="mcp-url"><TextField id="mcp-url" type="url" value={url} onChange={e => setUrl(e.target.value)} required disabled={locked} /></FormField>
        <FormField label="Authentication" htmlFor="mcp-auth"><SidebarSelect menuPortal id="mcp-auth" label="Authentication" hideLabel options={['API Key', 'None']} value={auth} onChange={value => setAuth(value as McpServer['auth'])} disabled={locked} open={selectOpen} onOpenChange={setSelectOpen} /></FormField>
        {auth === 'API Key' ? <FormField label="API key" htmlFor="mcp-secret"><TextField id="mcp-secret" type="password" autoComplete="new-password" value={secret} placeholder={server ? 'Leave blank to keep current key' : ''} onChange={e => setSecret(e.target.value)} disabled={locked} /></FormField> : null}
      </SettingsEditorSection>
      <SettingsEditorSection title="Availability" icon={<IconShieldCheck />}>
        <label className="ai-mcp-check"><input type="checkbox" checked={server ? server.status !== 'disabled' : false} disabled />Enabled</label>
        <small>Availability cannot be changed in this form yet.</small>
      </SettingsEditorSection>
      {error ? <p role="alert" className="ai-mcp-error">{error}</p> : null}
    </form>
  </SettingsEditor>
}

export function McpAccessDrawer({
  server,
  onClose,
  onSaved,
}: {
  server: McpServer
  onClose: () => void
  onSaved: (saved: McpServerBindings) => void
}) {
  const companyId = server.companyId
  const serverId = server.id

  const [version, setVersion] = useState<number>()
  const [agents, setAgents] = useState<AgentListItem[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [locked, setLocked] = useState(false)

  const mounted = useRef(true)
  const submitting = useRef(false)
  const saveAttempted = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const isCurrentCompany = () =>
    mounted.current
    && useCompanyStore.getState().companyId === companyId

  useEffect(() => {
    let active = true

    setLoading(true)
    setError(null)

    async function load() {
      try {
        if (
          server.dataSource !== 'database'
        ) {
          throw new Error('Reload this MCP server before assigning Agents.')
        }

        const [agentResult, bindings] = await Promise.all([
          fetchAgents(companyId),
          fetchMcpServerBindings(companyId, serverId),
        ])

        if (!active || !isCurrentCompany()) return

        if (
          agentResult.items.some(agent => agent.companyId !== companyId)
          || new Set(agentResult.items.map(agent => agent.id)).size
            !== agentResult.items.length
        ) {
          throw new Error('Invalid company Agent response.')
        }

        setAgents(
          [...agentResult.items].sort(
            (a, b) => a.name.localeCompare(b.name)
              || a.id.localeCompare(b.id),
          ),
        )
        setVersion(bindings.version)
        setSelected(new Set(bindings.agentIds))
      } catch (caught) {
        if (!active || !isCurrentCompany()) return

        setError(
          caught instanceof Error
            ? caught.message
            : 'Unable to load Agent assignments.',
        )
      } finally {
        if (active && isCurrentCompany()) setLoading(false)
      }
    }

    void load()

    return () => {
      active = false
    }
  }, [
    companyId,
    serverId,
    server.dataSource,
    attempt,
  ])

  const agentById = new Map(agents.map(agent => [agent.id, agent]))
  const missingIds = [...selected].filter(id => !agentById.has(id))
  const inactiveSelected = agents.some(
    agent => selected.has(agent.id) && agent.status !== 'active',
  )

  const filtered = agents.filter(agent =>
    agent.name.toLowerCase().includes(query.trim().toLowerCase()),
  )

  const selectable = filtered.filter(agent => agent.status === 'active')
  const all = selectable.length > 0
    && selectable.every(agent => selected.has(agent.id))

  const disabled = busy || locked || loading

  function toggleAgent(agent: AgentListItem) {
    if (disabled) return

    setSelected(previous => {
      const next = new Set(previous)

      if (next.has(agent.id)) {
        next.delete(agent.id)
      } else if (agent.status === 'active') {
        next.add(agent.id)
      }

      return next
    })
  }

  async function save() {
    if (
      submitting.current
      || saveAttempted.current
      || loading
      || locked
      || error
      || inactiveSelected
      || missingIds.length > 0
      || !isCurrentCompany()
      || version === undefined
    ) {
      return
    }

    submitting.current = true
    saveAttempted.current = true
    setBusy(true)
    setError(null)

    try {
      const saved = await saveMcpServerBindings(
        companyId,
        serverId,
        version,
        [...selected],
      )

      if (!isCurrentCompany()) return

      // 已收到保存确认，禁止旧回调再次提交。
      setLocked(true)
      onSaved(saved)
    } catch (caught) {
      if (!isCurrentCompany()) return

      // 网络失败时可能已经保存，要求重新打开后再操作。
      setLocked(true)
      setError(
        caught instanceof ApiError && caught.status === 409
          ? 'This server has changed. Close this drawer, reload the server list and try again.'
          : 'Saving could not be confirmed. Close this drawer and reload the server before trying again.',
      )
    } finally {
      submitting.current = false
      if (isCurrentCompany()) setBusy(false)
    }
  }

  return (
    <Drawer
      open
      className="ai-mcp-access-drawer"
      title="Manage agents"
      description={`${server.name} · Access to enabled, available tools`}
      closeLabel="Close manage agents"
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => void save()}
            disabled={
              disabled
              || !!error
              || inactiveSelected
              || missingIds.length > 0
            }
          >
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="ai-mcp-access-controls">
        <p className="ai-mcp-muted">
          Assigned Agents can use current and future tools that are enabled and available.
          Existing individual tool grants are managed separately.
        </p>
        <div className="ai-mcp-access-heading">
          <h3>Agents</h3>
          <span>{selected.size} selected</span>
        </div>

        <SearchField
          aria-label="Search agents"
          placeholder="Search agents…"
          value={query}
          onChange={event => setQuery(event.target.value)}
          disabled={disabled}
        />

        <div className="ai-tool-agent-selection">
          <span>{selected.size} selected</span>
          <Button
            variant="secondary"
            disabled={disabled || !!error || !selectable.length}
            onClick={() => setSelected(previous => {
              const next = new Set(previous)

              selectable.forEach(agent => {
                if (all) next.delete(agent.id)
                else next.add(agent.id)
              })

              return next
            })}
          >
            {all ? 'Deselect all results' : 'Select all results'}
          </Button>
        </div>
      </div>

      <div
        className="ai-mcp-access-list"
        role="region"
        aria-label="Agent assignments"
        tabIndex={0}
      >
        {loading ? (
          <p role="status">Loading agents…</p>
        ) : (
          <div className="ai-tool-agent-choices">
            {filtered.map(agent => (
              <div key={agent.id} title={`${agent.name} · ${agent.id}`}>
                <AgentAssignmentChoice
                  name={agent.name}
                  checked={selected.has(agent.id)}
                  disabled={
                    disabled
                    || !!error
                    || (
                      agent.status !== 'active'
                      && !selected.has(agent.id)
                    )
                  }
                  onChange={() => toggleAgent(agent)}
                />
              </div>
            ))}

            {!filtered.length && !error ? (
              <p>
                {agents.length
                  ? 'No matching agents.'
                  : 'No agents exist in this company yet.'}
              </p>
            ) : null}
          </div>
        )}
      </div>

      {inactiveSelected ? (
        <p role="alert">
          Deselect inactive Agents before saving.
        </p>
      ) : null}

      {missingIds.length > 0 ? (
        <div role="alert">
          <p>
            Some assigned Agents are unavailable. Remove these assignments
            before saving.
          </p>
          <Button
            variant="secondary"
            disabled={disabled || !!error}
            onClick={() => setSelected(previous =>
              new Set([...previous].filter(id => agentById.has(id))),
            )}
          >
            Remove unavailable assignments
          </Button>
        </div>
      ) : null}

      {error ? (
        <div role="alert">
          <p>{error}</p>
          {!locked ? (
            <Button
              variant="secondary"
              disabled={busy || loading}
              onClick={() => setAttempt(value => value + 1)}
            >
              Retry
            </Button>
          ) : null}
        </div>
      ) : null}

      <section
        className="ai-mcp-connection-scope"
        aria-label="Read-only connection details"
      >
        <header>
          <h3>Connection details</h3>
          <span>Read only</span>
        </header>
        <dl>
          <div>
            <dt>Server URL</dt>
            <dd title={server.url}>{server.url}</dd>
          </div>
          <div>
            <dt>Authentication</dt>
            <dd>{server.auth}</dd>
          </div>
        </dl>
      </section>
    </Drawer>
  )
}
