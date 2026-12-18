import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { InvitationActivationPage } from '@/modules/core/auth/pages/InvitationActivationPage'
import { GuestRoute } from '@/routes/GuestRoute'
import { ProtectedRoute } from '@/routes/ProtectedRoute'
import { AppShell } from '@/layouts/AppShell'
import { LoginPage } from '@/modules/core/auth/pages/LoginPage'
import { ForgotPasswordPage } from '@/modules/core/auth/pages/ForgotPasswordPage'
import { ResetPasswordPage } from '@/modules/core/auth/pages/ResetPasswordPage'
import { MfaChallengePage } from '@/modules/core/auth/pages/MfaChallengePage'
import { LoginMfaSetupPage } from '@/modules/core/auth/pages/LoginMfaSetupPage'
import { MfaSetupPage } from '@/modules/core/auth/pages/MfaSetupPage'
import { OAuthCallbackPage } from '@/modules/core/auth/pages/OAuthCallbackPage'
import { UsersPage } from '@/modules/core/identity/pages/UsersPage'
import { UserDetailPage } from '@/modules/core/identity/pages/UserDetailPage'
import { OrganizationPage } from '@/modules/core/identity/pages/OrganizationPage'
import { IdentityAccessRoute } from '@/modules/core/identity/IdentityAccessRoute'
import { RolesAndAccessPage } from '@/modules/core/identity/pages/RolesAndAccessPage'
import { ActivityPage } from '@/modules/core/identity/pages/ActivityPage'
import { CategoriesPage } from '@/modules/customer-revenue/pos/pages/CategoriesPage'
import { PosLayoutPage } from '@/modules/customer-revenue/pos/pages/PosLayoutPage'
import { TablesPage } from '@/modules/customer-revenue/pos/pages/TablesPage'
import { ItemsPage } from '@/modules/customer-revenue/pos/pages/ItemsPage'
import { ItemClassesPage } from '@/modules/customer-revenue/pos/pages/ItemClassesPage'
import { posFeDemoLink } from '@/navigation/sidebarNav'
import { PosFeDemoPage } from '@/modules/customer-revenue/pos/fe-demo/PosFeDemoPage'
import { ModulePlaceholderPage } from '@/pages/ModulePlaceholderPage'

function PosFeDemoRoute() {
  const { state } = useLocation()
  const navigate = useNavigate()
  const { t } = useTranslation()

  function goBack() {
    if (state?.fromPosSidebar === true) {
      navigate(-1)
      return
    }

    navigate('/', { replace: true })
  }

  return (
    <PosFeDemoPage back={
      <button type="button" className="waiter-demo__back" onClick={goBack}>
        <span aria-hidden="true">←</span> {t('common.back', { defaultValue: 'Back' })}
      </button>
    } />
  )
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<GuestRoute />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<Navigate to="/login" replace />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
        </Route>

        <Route path="/activate" element={<InvitationActivationPage />} />
        <Route path="/mfa/challenge" element={<MfaChallengePage />} />
        <Route path="/mfa/login-setup" element={<LoginMfaSetupPage />} />
        <Route path="/oauth/:provider/callback" element={<OAuthCallbackPage />} />

        <Route element={<ProtectedRoute />}>
          <Route path={posFeDemoLink.path} element={<PosFeDemoRoute />} />
          <Route element={<AppShell />}>
            <Route path="/" element={<Navigate to="/customer-revenue/pos/categories" replace />} />
            <Route path="/mfa/setup" element={<MfaSetupPage />} />
            <Route path="/overview/dashboard/executive-dashboard" element={<ModulePlaceholderPage />} />
            <Route path="/customer-revenue/pos/categories" element={<CategoriesPage />} />
            <Route path="/customer-revenue/floor-management/tables" element={<Navigate to="/customer-revenue/management/tables" replace />} />
            <Route path="/customer-revenue/management/tables" element={<TablesPage />} />
            <Route path="/customer-revenue/management/pos-layout" element={<PosLayoutPage />} />
            <Route path="/customer-revenue/pos/items" element={<ItemsPage />} />
            <Route path="/customer-revenue/pos/item-classes" element={<ItemClassesPage />} />

            <Route element={<IdentityAccessRoute />}>
              <Route path="/system/core/employees" element={<UsersPage />} />
              <Route path="/system/core/employees/:userId" element={<UserDetailPage />} />
              <Route path="/system/core/organization" element={<OrganizationPage />} />
              <Route path="/system/core/roles-and-access" element={<RolesAndAccessPage />} />
              <Route path="/system/core/activity" element={<ActivityPage />} />
            </Route>
            <Route path="*" element={null} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

