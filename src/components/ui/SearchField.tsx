import type { ComponentProps, ReactNode } from 'react'
import { IconSearch } from '@/components/icons/Icons'
import { TextField } from './TextField'
import './SearchField.css'

type SearchFieldProps = Omit<ComponentProps<typeof TextField>, 'type' | 'children'> & {
  children?: ReactNode
  containerClassName?: string
}

export function SearchField({ children, containerClassName = '', ...inputProps }: SearchFieldProps) {
  return <div className={`ui-search-field ${containerClassName}`.trim()}>
    <IconSearch aria-hidden="true" />
    <TextField {...inputProps} type="search" />
    {children}
  </div>
}
