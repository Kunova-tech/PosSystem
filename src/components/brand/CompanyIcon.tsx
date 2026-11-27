import { useThemeStore } from '@/stores/themeStore'

type CompanyIconProps = {
  className?: string
  alt?: string
}

export function CompanyIcon({ className, alt = '' }: CompanyIconProps) {
  const theme = useThemeStore((state) => state.theme)

  return (
    <img
      className={className}
      src={theme === 'dark' ? '/brand/aiosnova_logo_darkmode.png' : '/brand/aiosnova_logo_lightmode.png'}
      alt={alt}
    />
  )
}
