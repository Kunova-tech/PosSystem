import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import './TablePanel.css'

type TablePanelProps = ComponentPropsWithoutRef<'section'> & {
  header?: ReactNode
}

export function TablePanel({ className = '', children, header, ...props }: TablePanelProps) {
  return <section className={`identity-panel identity-directory-panel identity-directory-design ui-table-panel ${className}`} {...props}>{header}{children}</section>
}
