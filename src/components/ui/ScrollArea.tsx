import { forwardRef, type ComponentPropsWithoutRef } from 'react'
import './ScrollArea.css'

type ScrollAreaProps = ComponentPropsWithoutRef<'div'>

export const ScrollArea = forwardRef<HTMLDivElement, ScrollAreaProps>(
  function ScrollArea({ className = '', tabIndex = 0, ...props }, ref) {
    return <div ref={ref} tabIndex={tabIndex} className={['ui-scroll-area', className].filter(Boolean).join(' ')} {...props} />
  },
)
