import './BrandLogo.css'
import { CompanyIcon } from './CompanyIcon'

type BrandLogoProps = {
  compact?: boolean
  stacked?: boolean
}

export function BrandLogo({ compact = false, stacked = false }: BrandLogoProps) {
  const className = [
    'brand-logo',
    compact ? 'brand-logo--compact' : '',
    stacked ? 'brand-logo--stacked' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <span className={className} aria-label="AIOS NOVA">
      <CompanyIcon className="brand-logo__mark" />
      <span className="brand-logo__wordmark">AIOS NOVA</span>
    </span>
  )
}
