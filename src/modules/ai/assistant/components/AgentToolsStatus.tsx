import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { GlassButton } from '@/components/ui/GlassButton'
import { fetchAgentTools, type AgentTool } from '../services/toolChatService'
import { unifiedAgentChat } from '../services/chatReplyService'
import './AgentToolsStatus.css'

export function AgentToolsStatus({ companyId, agentId, ready }: {
  companyId: string; agentId?: string; ready: boolean
}) {
  const { t } = useTranslation()
  const [version, setVersion] = useState(0)
  const [state, setState] = useState<{ scope: string; items: AgentTool[]; error: boolean; loading: boolean }>()
  const scope = `${companyId}:${agentId}`
  useEffect(() => {
    if (!unifiedAgentChat || !ready || !companyId) return
    const controller = new AbortController()
    let current = true
    setState({ scope, items: [], error: false, loading: true })
    void fetchAgentTools(companyId, agentId, controller.signal).then(items => {
      if (current) setState({ scope, items, error: false, loading: false })
    }).catch(error => {
      if (current && error?.name !== 'AbortError') setState({ scope, items: [], error: true, loading: false })
    })
    return () => { current = false; controller.abort() }
  }, [companyId, agentId, ready, scope, version])
  useEffect(() => {
    const refresh = () => setVersion(value => value + 1)
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  if (!unifiedAgentChat || !ready || !companyId) return null
  const value = state?.scope === scope ? state : undefined
  return <section className="ai-agent-tool-details">
    <div className="ai-agent-tool-details__heading">
      <strong>{t('ai.assistant.availableTools', 'Available tools')}</strong>
      <GlassButton disabled={value?.loading}
        onClick={() => setVersion(value => value + 1)}>{t('ai.assistant.refreshTools', 'Refresh')}</GlassButton>
    </div>
      {value?.error ? <p role="alert">{t('ai.assistant.toolsLoadFailed', 'Unable to load tools. Refresh to retry.')}</p>
        : !value || value.loading ? <p>{t('ai.assistant.toolsLoading', 'Checking tools…')}</p>
          : value.items.length === 0 ? <p>{t('ai.assistant.noAvailableTools', 'No available tools.')}</p>
            : <ul>{value.items.map(item => <li key={item.functionName}>
              <span>{item.source === 'mcp' ? 'MCP' : 'Tool'}</span> {item.name}
            </li>)}</ul>}
  </section>
}
