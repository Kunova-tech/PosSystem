import type { ReactNode } from 'react'
import { IconAlertTriangle, IconInfo } from '@/components/icons/Icons'

type Props = {
  tone?: 'warning' | 'error' | 'info'
  role?: 'alert' | 'status'
  children: ReactNode
}

export function ItemClassNotice({ tone = 'error', role = 'alert', children }: Props) {
  return <div className="pos-classes__notice" data-tone={tone} role={role}>
    {tone === 'info' ? <IconInfo /> : <IconAlertTriangle />}
    <div>{children}</div>
  </div>
}
