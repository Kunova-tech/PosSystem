import type { ReactNode, RefObject } from 'react'
import './DataTable.css'

type DataTableProps = {
  className: string
  tableClassName?: string
  layout?: 'table' | 'custom'
  ariaLabel: string
  scrollRef?: RefObject<HTMLDivElement | null>
  ariaBusy?: boolean
  beforeTable?: ReactNode
  afterTable?: ReactNode
  children: ReactNode
}

/** Shared scrollable table frame used by identity directory and activity tables. */
export function DataTable({
  className,
  tableClassName = '',
  layout = 'table',
  ariaLabel,
  scrollRef,
  ariaBusy,
  beforeTable,
  afterTable,
  children,
}: DataTableProps) {
  return <div className={className} ref={scrollRef} tabIndex={0} aria-busy={ariaBusy} aria-label={ariaLabel}>
    {beforeTable}
    {layout === 'table' ? <table className={`ui-data-table ${tableClassName}`}>{children}</table> : children}
    {afterTable}
  </div>
}
