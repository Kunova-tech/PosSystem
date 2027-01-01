import type { ComponentPropsWithoutRef } from 'react'
import './StatusButton.css'

type StatusButtonProps = Omit<ComponentPropsWithoutRef<'button'>, 'type'> & {
  active: boolean | null
}

export function StatusButton({ active, className, ...props }: StatusButtonProps) {
  const tone = active === null ? 'is-neutral' : active ? 'is-active' : 'is-inactive'
  const classes = ['ui-status-button', tone, className].filter(Boolean).join(' ')
  return <button {...props} type="button" className={classes} />
}
