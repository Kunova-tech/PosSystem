import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import './TableToolbar.css'

type TableToolbarProps = Omit<ComponentPropsWithoutRef<'form'>, 'children'> & {
  search: ReactNode
  filters?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  panel?: boolean
}

export function TableToolbar({ search, filters, actions, children, panel = false, className = '', ...formProps }: TableToolbarProps) {
  const toolbar = (
    <div className="ui-table-toolbar">
      <div className="ui-table-toolbar__search">{search}</div>
      {filters}
      {actions ? <div className="ui-table-toolbar__actions">{actions}</div> : null}
    </div>
  )

  if (panel) {
    return <form className={`ui-filter-panel ${className}`.trim()} {...formProps}>{toolbar}{children}</form>
  }

  if (className) return <div className={className}>{toolbar}{children}</div>
  return children ? <>{toolbar}{children}</> : toolbar
}
