import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { IconX } from '@/components/icons/Icons'
import { Button } from '@/components/ui/Button'
import { AgentToolsStatus } from './AgentToolsStatus'
import './AgentInfoPopover.css'

export function agentInfoPosition(rect: { left: number; top: number; bottom: number },
  viewport: { width: number; height: number }, contentHeight: number) {
  const width = Math.max(0, Math.min(320, viewport.width - 16))
  const above = Math.max(0, rect.top - 16), below = Math.max(0, viewport.height - rect.bottom - 16)
  const height = Math.min(contentHeight, 360)
  const up = above >= height || above > below
  const maxHeight = Math.min(360, up ? above : below)
  return { width, maxHeight, left: Math.max(8, Math.min(rect.left, viewport.width - width - 8)),
    top: up ? Math.max(8, rect.top - 8 - Math.min(height, maxHeight)) : rect.bottom + 8 }
}

export function AgentInfoPopover({ anchor, companyId, agentId, name, onClose }: {
  anchor: RefObject<HTMLElement | null>; companyId: string; agentId?: string; name: string; onClose: () => void
}) {
  const { t } = useTranslation()
  const panel = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<ReturnType<typeof agentInfoPosition>>()
  useLayoutEffect(() => {
    const place = () => {
      if (!anchor.current || !panel.current) return
      setPosition(agentInfoPosition(anchor.current.getBoundingClientRect(),
        { width: window.innerWidth, height: window.innerHeight }, panel.current.scrollHeight))
    }
    place()
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(place)
    if (panel.current) observer?.observe(panel.current)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => { observer?.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [anchor, companyId, agentId])
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!panel.current?.contains(event.target as Node) && !anchor.current?.contains(event.target as Node)) onClose()
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
        anchor.current?.querySelector('button')?.focus({ preventScroll: true })
      }
    }
    panel.current?.querySelector('button')?.focus({ preventScroll: true })
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', key) }
  }, [anchor, onClose])
  return createPortal(<div ref={panel} role="dialog" aria-modal="false" aria-label={name}
    className="ai-agent-info-popover" style={{ ...position, visibility: position ? 'visible' : 'hidden' }}>
    <div className="ai-agent-info-popover__header"><strong>{name}</strong>
      <Button variant="ghost" size="icon" className="ai-agent-info-popover__close" aria-label={t('common.dismiss', 'Dismiss')} onClick={() => {
        onClose(); anchor.current?.querySelector('button')?.focus({ preventScroll: true })
      }}><IconX /></Button>
    </div>
    <p className="ai-agent-info-popover__hint">{agentId
      ? t('ai.assistant.agentAccessHint', 'Knowledge and tools follow this Agent’s assignments.')
      : t('ai.assistant.assistantAccessHint', 'Ordinary assistant. Uses company-authorized basic tools, without Agent knowledge or MCP permissions.')}</p>
    <AgentToolsStatus companyId={companyId} agentId={agentId} ready />
  </div>, document.body)
}
