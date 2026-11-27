import { createContext, useState, type ReactNode } from 'react'
import { Outlet } from 'react-router-dom'
import { Sidebar } from '@/components/navigation/Sidebar'
import { ModuleTabs } from './ModuleTabs'
import { CompanyTabs } from './CompanyTabs'
import './AppShell.css'
import { IdentityNavigationAccessProvider } from '@/modules/core/identity/IdentityNavigationAccess'

type PageHeader = {
  titleKey: string
  titleValues?: Record<string, string>
  descriptionKey?: string
  titleAside?: ReactNode
} | null

export const AppShellHeaderContext = createContext<(header: PageHeader) => void>(() => {})

type AppShellProps = { children?: ReactNode }

export function AppShell({ children }: AppShellProps) {
  const [, setHeader] = useState<PageHeader>(null)

  return (
    <IdentityNavigationAccessProvider>
      <AppShellHeaderContext.Provider value={setHeader}>
      <div className="app-shell">
        <Sidebar />
        <div className="app-shell__workspace">
          <CompanyTabs />
          <ModuleTabs />
          <main className="app-shell__main">{children ?? <Outlet />}</main>
        </div>
      </div>
      </AppShellHeaderContext.Provider>
    </IdentityNavigationAccessProvider>
  )
}
