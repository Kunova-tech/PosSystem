import type { ComponentProps, ReactNode } from 'react'
import { GlassFormDialog } from '@/components/ui/GlassFormDialog'
import { IconAlertTriangle, IconCircleCheck } from '@/components/icons/Icons'
import './AccessDialog.css'

export function AccessDialog(props: ComponentProps<typeof GlassFormDialog>) {
  return <GlassFormDialog {...props} className={`access-dialog ${props.className ?? ''}`} />
}

export function AccessMemberRow({ name, details, reason, checked, disabled, onChange }: {
  name: string; details?: ReactNode; reason?: ReactNode; checked: boolean; disabled: boolean; onChange: (checked: boolean) => void
}) {
  return <label className="access-dialog__member" data-selected={checked} data-disabled={disabled}>
    <input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
    <span><strong>{name}</strong>{details && <small>{details}</small>}{reason && <small>{reason}</small>}</span>
  </label>
}

export function AccessResultList({ rows }: { rows: { id:string; name:string; skipped:boolean; details:ReactNode }[] }) {
  return <ul className="access-dialog__results">{rows.map(row => <li key={row.id} data-skipped={row.skipped}>
    {row.skipped ? <IconAlertTriangle aria-hidden="true" /> : <IconCircleCheck aria-hidden="true" />}
    <div><strong>{row.name}</strong><div>{row.details}</div></div>
  </li>)}</ul>
}
