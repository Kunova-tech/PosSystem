import { AccountsPage } from '@/modules/customer-revenue/pos/pages/AccountsPage'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { lazyPage } from './lazyPage'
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
import { IdentityAccessRoute } from '@/modules/core/identity/IdentityAccessRoute'
import { CategoriesPage } from '@/modules/customer-revenue/pos/pages/CategoriesPage'
import { usePosCatalogLookup } from '@/modules/customer-revenue/pos/hooks/usePosCatalog'
import { companyProfileLink, posFeDemoLink } from '@/navigation/sidebarNav'
import { ModulePlaceholderPage } from '@/pages/ModulePlaceholderPage'

const UsersPage = lazyPage(() => import('@/modules/core/identity/pages/UsersPage').then(module => module.UsersPage))
const UserDetailPage = lazyPage(() => import('@/modules/core/identity/pages/UserDetailPage').then(module => module.UserDetailPage))
const OrganizationPage = lazyPage(() => import('@/modules/core/identity/pages/OrganizationPage').then(module => module.OrganizationPage))
const RolesAndAccessPage = lazyPage(() => import('@/modules/core/identity/pages/RolesAndAccessPage').then(module => module.RolesAndAccessPage))
const ActivityPage = lazyPage(() => import('@/modules/core/identity/pages/ActivityPage').then(module => module.ActivityPage))
const PosLayoutPage = lazyPage(() => import('@/modules/customer-revenue/pos/pages/PosLayoutPage').then(module => module.PosLayoutPage))
const TablesPage = lazyPage(() => import('@/modules/customer-revenue/pos/pages/TablesPage').then(module => module.TablesPage))
const PaymentMethodsPage = lazyPage(() => import('@/modules/customer-revenue/pos/pages/PaymentMethodsPage').then(module => module.PaymentMethodsPage))
const PaymentsPage = lazyPage(() => import('@/modules/customer-revenue/pos/pages/PaymentsPage').then(module => module.PaymentsPage))
const OrdersPage = lazyPage(() => import('@/modules/customer-revenue/pos/pages/OrdersPage').then(module => module.OrdersPage))
const ItemsPage = lazyPage(() => import('@/modules/customer-revenue/pos/pages/ItemsPage').then(module => module.ItemsPage))
const ItemClassesPage = lazyPage(() => import('@/modules/customer-revenue/pos/pages/ItemClassesPage').then(module => module.ItemClassesPage))
const PosFeDemoPage = lazyPage(() => import('@/modules/customer-revenue/pos/fe-demo/PosFeDemoPage').then(module => module.PosFeDemoPage))
const CompanyProfilePage = lazyPage(() => import('@/modules/customer-revenue/pos/pages/CompanyProfilePage').then(module => module.CompanyProfilePage))

function PosCatalogRoute() {
  const catalog = usePosCatalogLookup()
  return <Outlet context={catalog} />
}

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
          <Route element={<PosCatalogRoute />}>
            <Route path={posFeDemoLink.path} element={<PosFeDemoRoute />} />
          </Route>
          <Route element={<AppShell />}>
            <Route path="/" element={<Navigate to="/customer-revenue/pos/categories" replace />} />
            <Route path="/mfa/setup" element={<MfaSetupPage />} />
            <Route path="/overview/dashboard/executive-dashboard" element={<ModulePlaceholderPage />} />
            <Route path="/customer-revenue/floor-management/tables" element={<Navigate to="/customer-revenue/management/tables" replace />} />
            <Route path={companyProfileLink.path} element={<CompanyProfilePage />} />
            <Route element={<PosCatalogRoute />}>
              <Route path="/customer-revenue/accounts/account" element={<AccountsPage />} />
              <Route path="/customer-revenue/pos/categories" element={<CategoriesPage />} />
              <Route path="/customer-revenue/pos/payment-methods" element={<PaymentMethodsPage />} />
              <Route path="/customer-revenue/pos/payments" element={<PaymentsPage />} />
              <Route path="/customer-revenue/pos/orders" element={<OrdersPage />} />
              <Route path="/customer-revenue/pos/voided-items" element={<OrdersPage voided />} />
              <Route path="/customer-revenue/pos/voided-order" element={<Navigate to="/customer-revenue/pos/voided-items" replace />} />
              <Route path="/customer-revenue/management/tables" element={<TablesPage />} />
              <Route path="/customer-revenue/management/pos-layout" element={<PosLayoutPage />} />
              <Route path="/customer-revenue/pos/items" element={<ItemsPage />} />
              <Route path="/customer-revenue/pos/item-classes" element={<ItemClassesPage />} />
            </Route>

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

