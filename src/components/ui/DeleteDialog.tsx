import type { ComponentProps } from 'react'
import { GlassFormDialog } from './GlassFormDialog'
import './DeleteDialog.css'

type Props = Omit<ComponentProps<typeof GlassFormDialog>, 'variant' | 'icon'> & { expanded?: boolean }

/** Shared deletion confirmation. Callers retain validation, warnings and submit handlers. */
export function DeleteDialog({ items, description, expanded = false, className = '', ...props }: Props) {
  return <GlassFormDialog {...props} variant="deletion" className={`ui-delete-dialog${expanded ? ' ui-delete-dialog--expanded' : ''} ${className}`} description={
    <div className="ui-delete-dialog__content">
      {items?.length ? <ul className="ui-delete-dialog__items">{items.map(item => <li key={item.id}>
        <strong>{item.name}</strong>{item.details && <div>{item.details}</div>}
      </li>)}</ul> : null}
      <div>{description}</div>
    </div>
  } />
}
