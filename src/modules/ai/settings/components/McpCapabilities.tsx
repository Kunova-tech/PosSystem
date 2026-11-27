import { useState, type ReactNode } from 'react'
import type { McpCapability } from '../services/mcpService'

type Schema = Record<string, unknown>
export function schemaObject(value: unknown): Schema | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Schema : null
}
export function schemaType(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'Any value' : 'No value allowed'
  const schema = schemaObject(value)
  if (!schema) return 'Unspecified'
  if (typeof schema.type === 'string') return schema.type
  if (Array.isArray(schema.type)) return schema.type.filter(type => typeof type === 'string').join(' | ')
  if (typeof schema.$ref === 'string') return schema.$ref
  for (const key of ['oneOf', 'anyOf', 'allOf']) if (Array.isArray(schema[key])) return `${key}: ${(schema[key] as unknown[]).map(schemaType).join(' | ')}`
  return schema.properties ? 'object' : schema.items ? 'array' : 'Unspecified'
}
function SchemaFields({ value, depth = 0 }: { value: unknown; depth?: number }) {
  const schema = schemaObject(value)
  const properties = schemaObject(schema?.properties)
  const required = Array.isArray(schema?.required) ? schema.required : []
  if (!properties) return <p className="ai-mcp-muted">{schemaType(value)} · See complete schema for constraints.</p>
  return <dl className="ai-mcp-schema-fields">{Object.entries(properties).map(([name, raw]) => {
    const field = schemaObject(raw)
    const nested = field?.properties ? field : schemaObject(field?.items)?.properties ? field?.items : null
    return <div key={name}>
      <dt><code>{name}</code><span>{schemaType(raw)} · {required.includes(name) ? 'Required' : 'Optional'}</span></dt>
      <dd>{typeof field?.description === 'string' ? <p>{field.description}</p> : null}
        {Array.isArray(field?.enum) ? <p>Allowed values: <code>{field.enum.map(item => JSON.stringify(item)).join(', ')}</code></p> : null}
        {field && 'const' in field ? <p>Fixed value: <code>{JSON.stringify(field.const)}</code></p> : null}
        {nested && depth < 5 ? <details><summary>Nested fields</summary><SchemaFields value={nested} depth={depth + 1} /></details> : null}
      </dd>
    </div>
  })}</dl>
}
export function McpCapabilities({ capabilities, refresh, controls, disabledServer }: {
  capabilities: McpCapability[]; refresh: ReactNode; controls: (cap: McpCapability) => ReactNode; disabledServer: boolean
}) {
  const [detailId, setDetailId] = useState<string | null>(null)
  const [schemaView, setSchemaView] = useState<'fields' | 'json'>('fields')
  function openDetail(cap: McpCapability) { setDetailId(cap.id ?? cap.name); setSchemaView('fields') }
  const detail = capabilities.find(cap => (cap.id ?? cap.name) === detailId)
  return <section className="ai-mcp-card ai-mcp-capabilities">
    <header>{detail ? <div><button type="button" className="ai-mcp-capability-link" onClick={() => setDetailId(null)}>‹ Back to capabilities</button><h3>{detail.name}</h3></div> : <h3>Capabilities</h3>}{!detail ? refresh : null}</header>
    {detail ? <div className="ai-mcp-schema-tabs" role="group" aria-label="Parameter view">
      <button type="button" aria-pressed={schemaView === 'fields'} onClick={() => setSchemaView('fields')}>Fields</button>
      <button type="button" aria-pressed={schemaView === 'json'} onClick={() => setSchemaView('json')}>Raw JSON</button>
    </div> : null}
    <div className="ai-mcp-card-body" key={detail?.id ?? detail?.name ?? 'list'}>
      {detail ? <>
        {schemaView === 'fields' ? <>
          <p className="ai-mcp-capability-purpose">{detail.description || 'No description provided by this MCP server.'}</p>
          <h4 className="ai-mcp-schema-heading">Parameters <small>{Array.isArray(detail.inputSchema?.required) ? detail.inputSchema.required.length : 0} required</small></h4>
          {detail.inputSchema ? <SchemaFields value={detail.inputSchema} /> : <p>No parameter schema provided.</p>}
        </> : detail.inputSchema ? <pre className="ai-mcp-schema-json">{JSON.stringify(detail.inputSchema, null, 2)}</pre> : <p>No parameter schema provided.</p>}
      </> : <>{capabilities.map(cap => {
        const enabled = !disabledServer && cap.enabled
        return <div className="ai-mcp-capability" key={cap.id ?? cap.name}>
          <div className="ai-mcp-capability-line"><button type="button" className="ai-mcp-capability-name" title={cap.name} onClick={() => openDetail(cap)}><code>{cap.name}</code></button><span className={`ai-mcp-capability-status ${enabled ? 'is-enabled' : ''}`} title={enabled ? 'Enabled' : 'Disabled'} aria-label={enabled ? 'Enabled' : 'Disabled'}>{enabled ? 'Enabled' : 'Disabled'}</span>{controls(cap)}<button type="button" className="ai-mcp-capability-link" aria-label={`View parameters for ${cap.name}`} onClick={() => openDetail(cap)}>›</button></div>
        </div>
      })}{!capabilities.length ? <p>No saved tools in this server catalog.</p> : null}</>}
    </div>
  </section>
}
