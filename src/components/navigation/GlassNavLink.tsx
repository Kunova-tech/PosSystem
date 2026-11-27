import { NavLink, type NavLinkProps } from 'react-router-dom'

/** Shared glass navigation surface with router-aware selection and keyboard focus. */
export function GlassNavLink({ className, ...props }: NavLinkProps) {
  return (
    <NavLink
      {...props}
      className={state => [
        'sidebar__item',
        state.isActive ? 'sidebar__item--active' : '',
        typeof className === 'function' ? className(state) : className,
      ].filter(Boolean).join(' ')}
    />
  )
}
