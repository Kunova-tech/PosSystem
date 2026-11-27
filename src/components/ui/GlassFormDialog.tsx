import type { ComponentProps } from 'react'
import { ConfirmDialog } from './ConfirmDialog'
import './GlassFormDialog.css'

/** Shared form dialog appearance, retaining ConfirmDialog's focus and busy guards. */
export function GlassFormDialog({ className = '', variant = 'info', ...props }: ComponentProps<typeof ConfirmDialog>) {
  return <ConfirmDialog {...props} variant={variant} className={`ui-glass-form-dialog ${className}`} />
}
