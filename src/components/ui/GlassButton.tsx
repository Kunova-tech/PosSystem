import { forwardRef, type ComponentPropsWithoutRef } from 'react'
import { Button } from './Button'
import './GlassButton.css'

type GlassButtonProps = Omit<ComponentPropsWithoutRef<typeof Button>, 'variant' | 'size'>

/** Compact glass action button for page headers and toolbars. */
export const GlassButton = forwardRef<HTMLButtonElement, GlassButtonProps>(function GlassButton(
  { className = '', children, ...props },
  ref,
) {
  return (
    <Button ref={ref} variant="ghost" className={['ui-glass-button', className].filter(Boolean).join(' ')} {...props}>
      {children}
    </Button>
  )
})
