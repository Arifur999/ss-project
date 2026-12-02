import React, { Suspense } from 'react'
import { lazyWithReload } from './lib/lazyWithReload'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import { AuthProvider, useAuth } from './context/AuthContext'
import { canReach, firstAllowedPath } from './lib/permissions'
import { shouldChoosePlan } from './lib/subscriptionState'
import { LanguageProvider } from './context/LanguageContext'
import ConfirmDialogHost from './components/ConfirmDialog'
import Layout from './components/Layout'
// Login stays eager: it is the one screen a signed-out visitor always lands
// on, so making it a separate chunk would add a round trip to the very first
// paint. Register and ForgotPassword are rarely opened, and a signed-in owner
// - which is most traffic, every day - never opens any of them, so those two
// leave the entry chunk.
import Login from './pages/Login'
const Register = lazyWithReload(() => import('./pages/Register'))
const ForgotPassword = lazyWithReload(() => import('./pages/ForgotPassword'))
// Public: the app stores link to these, so they open signed in or out.
const PrivacyPolicy = lazyWithReload(() => import('./pages/legal/PrivacyPolicy'))
const AccountDeletion = lazyWithReload(() => import('./pages/legal/AccountDeletion'))

// Each screen is its own chunk, fetched the first time it is opened. Before
// this, App.tsx imported all 56 of them up front, so every visit downloaded
// and parsed the entire application before the first screen could render -
// which is why a page showing twenty rows took as long as one showing three
// thousand.
const SubscriptionPlans = lazyWithReload(() => import('./pages/SubscriptionPlans'))
const SubscriptionCheckout = lazyWithReload(() => import('./pages/SubscriptionPlans').then(m => ({ default: m.SubscriptionCheckout })))
const Dashboard = lazyWithReload(() => import('./pages/Dashboard'))
const Balance = lazyWithReload(() => import('./pages/Balance'))
const AccountLedger = lazyWithReload(() => import('./pages/AccountLedger'))
const InvestWithdraw = lazyWithReload(() => import('./pages/transactions/Invest'))
const ProfitWithdraw = lazyWithReload(() => import('./pages/transactions/ProfitWithdraw'))
const Adjustments = lazyWithReload(() => import('./pages/transactions/Adjustments'))
const ShareholderDashboard = lazyWithReload(() => import('./pages/transactions/ShareholderDashboard'))
const ExpenseDashboard = lazyWithReload(() => import('./pages/expenses/ExpenseDashboard'))
const ExpenseTransactions = lazyWithReload(() => import('./pages/expenses/ExpenseTransactions'))
const ProductList = lazyWithReload(() => import('./pages/ProductList'))
const UpdatePrice = lazyWithReload(() => import('./pages/products/UpdatePrice'))
// Damage is closed for now - see lib/upcoming. The pages are left imported
// and untouched so opening the section again is a routing change, not a
// rebuild.
const ComingSoon = lazyWithReload(() => import('./pages/ComingSoon'))
const DamageDashboard = lazyWithReload(() => import('./pages/damage/DamageDashboard'))
const DamageEntries = lazyWithReload(() => import('./pages/damage/DamageEntries'))
const DamageReceive = lazyWithReload(() => import('./pages/damage/DamageReceive'))
const DamageTransactions = lazyWithReload(() => import('./pages/damage/DamageTransactions'))
const PurchaseOrders = lazyWithReload(() => import('./pages/purchase/PurchaseOrders'))
const SupplierPayments = lazyWithReload(() => import('./pages/purchase/SupplierPayments'))
const SupplierDashboard = lazyWithReload(() => import('./pages/purchase/SupplierDashboard'))
const SupplierReport = lazyWithReload(() => import('./pages/purchase/SupplierReport'))
const PurchaseLedger = lazyWithReload(() => import('./pages/purchase/PurchaseLedger'))
const DraftPurchaseOrders = lazyWithReload(() => import('./pages/purchase/DraftPurchaseOrders'))
const PendingProducts = lazyWithReload(() => import('./pages/purchase/PendingProducts'))
const ReceiveLedger = lazyWithReload(() => import('./pages/purchase/ReceiveLedger'))
const DraftSales = lazyWithReload(() => import('./pages/sales/DraftSales'))
const Inventory = lazyWithReload(() => import('./pages/Inventory'))
const Sales = lazyWithReload(() => import('./pages/Sales'))
const CustomerList = lazyWithReload(() => import('./pages/customers/CustomerList'))
const CustomerDueReceived = lazyWithReload(() => import('./pages/customers/CustomerDueReceived'))
const CustomerLedger = lazyWithReload(() => import('./pages/customers/CustomerLedger'))
const CustomerDashboard = lazyWithReload(() => import('./pages/customers/CustomerDashboard'))
const MonthlyReport = lazyWithReload(() => import('./pages/reports/MonthlyReport'))
const YearlyReport = lazyWithReload(() => import('./pages/reports/YearlyReport'))
const ReportSummary = lazyWithReload(() => import('./pages/reports/ReportSummary'))
const Settings = lazyWithReload(() => import('./pages/Settings'))
// Four sections moved out of Settings to sit beside the data they describe.
const ShareholderList = lazyWithReload(() => import('./pages/transactions/ShareholderList'))
const Wallet = lazyWithReload(() => import('./pages/balance/Wallet'))
const SupplierLedger = lazyWithReload(() => import('./pages/purchase/SupplierLedger'))
const SupplierTargets = lazyWithReload(() => import('./pages/purchase/SupplierTargets'))
const MonthlyTarget = lazyWithReload(() => import('./pages/reports/MonthlyTarget'))
const PurchaseTarget = lazyWithReload(() => import('./pages/reports/PurchaseTarget'))
const CurrentPlan = lazyWithReload(() => import('./pages/CurrentPlan'))
const BillingHistory = lazyWithReload(() => import('./pages/BillingHistory'))
const SmsPackages = lazyWithReload(() => import('./pages/SmsPackages'))
const EmployeeDashboard = lazyWithReload(() => import('./pages/employees/EmployeeDashboard'))
const EmployeeList = lazyWithReload(() => import('./pages/employees/EmployeeList'))
const EmployeeTransactions = lazyWithReload(() => import('./pages/employees/EmployeeTransactions'))
const EmployeeAttendance = lazyWithReload(() => import('./pages/employees/EmployeeAttendance'))
const LoanLenderList = lazyWithReload(() => import('./pages/loans/LoanLenderList'))
const LoanTransactions = lazyWithReload(() => import('./pages/loans/LoanTransactions'))
const LoanLedger = lazyWithReload(() => import('./pages/loans/LoanLedger'))
const LoanDashboard = lazyWithReload(() => import('./pages/loans/LoanDashboard'))
const Marketing = lazyWithReload(() => import('./pages/Marketing'))
const RecycleBin = lazyWithReload(() => import('./pages/RecycleBin'))
const SuperAdminFinance = lazyWithReload(() => import('./pages/super-admin/SuperAdminFinance'))
const SuperAdminReports = lazyWithReload(() => import('./pages/super-admin/SuperAdminReports'))
const SuperAdminActivity = lazyWithReload(() => import('./pages/super-admin/SuperAdminActivity'))
const SuperAdminSms = lazyWithReload(() => import('./pages/super-admin/SuperAdminSms'))
const SuperAdminSupport = lazyWithReload(() => import('./pages/super-admin/SuperAdminSupport'))
// The super admin's own frame and the pages rebuilt from the design canvas.
const SuperAdminLayout = lazyWithReload(() => import('./pages/super-admin/sa/SuperAdminLayout'))
const SuperAdminCustomers = lazyWithReload(() => import('./pages/super-admin/sa/SuperAdminCustomers'))
const SuperAdminCustomer = lazyWithReload(() => import('./pages/super-admin/sa/SuperAdminCustomer'))
const SuperAdminApprovals = lazyWithReload(() => import('./pages/super-admin/sa/SuperAdminApprovals'))
const SuperAdminOverview = lazyWithReload(() => import('./pages/super-admin/sa/SuperAdminOverview'))
const SuperAdminPlans = lazyWithReload(() => import('./pages/super-admin/sa/SuperAdminPlans'))
const SuperAdminMessages = lazyWithReload(() => import('./pages/super-admin/sa/SuperAdminMessages'))
const SuperAdminSettingsPage = lazyWithReload(() => import('./pages/super-admin/sa/SuperAdminSettingsPage'))
const SupportTickets = lazyWithReload(() => import('./pages/support/SupportTickets'))
const GuidelineVideos = lazyWithReload(() => import('./pages/support/GuidelineVideos'))


function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, subscription, subscriptionStatus, subscriptionLocked, signOut } = useAuth()
  const lockContent = {
    pending: {
      title: 'Waiting for admin approval',
      // Pending means one thing: a payment was submitted and is being checked.
      // It used to say "your registration request has been submitted", which
      // told a brand-new owner that signing up itself needed approval.
      message: 'Your payment has been submitted and is being verified. Access will open as soon as it is approved.',
      tone: 'bg-brand-blue-soft text-brand-blue',
    },
    blocked: {
      title: 'Account blocked',
      message: 'Your owner account is currently blocked. Please contact the super admin to restore access.',
      tone: 'bg-red-50 text-brand-red',
    },
    suspended: {
      title: 'Account suspended',
      message: 'Your owner account is currently suspended. Please contact administration to restore access.',
      tone: 'bg-red-50 text-brand-red',
    },
    none: {
      title: 'Account not ready',
      message: 'Your owner account setup is not complete yet. Please contact the super admin.',
      tone: 'bg-slate-100 text-slate-600',
    },
  } as const
  const currentLock = lockContent[subscriptionStatus === 'active' ? 'none' : subscriptionStatus as keyof typeof lockContent] || lockContent.none
  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-white">
      <div className="text-center">
        <div className="animate-spin w-10 h-10 border-4 border-brand-green border-t-transparent rounded-full mx-auto mb-3" />
        <p className="text-slate-500 text-sm">Loading...</p>
      </div>
    </div>
  )
  if (!user) return <Navigate to="/login" replace />
  // Nothing running, whether it never started or it ran out: send the owner
  // straight to plan selection instead of a dead-end message - that is the
  // only place they can actually fix it.
  //
  // Deliberately NOT for 'pending'. That owner has submitted a payment and is
  // waiting for approval; sending them back to the plans would invite a
  // second one.
  if (shouldChoosePlan(subscriptionStatus)) return <Navigate to="/choose-plan" replace />
  if (subscriptionLocked) return (
    <div className="min-h-screen bg-white flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xl">
        <div className={`mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl ${currentLock.tone}`}>
          <span className="text-2xl font-bold">!</span>
        </div>
        <h1 className="text-xl font-bold text-slate-900">{currentLock.title}</h1>
        <p className="mt-2 text-sm text-slate-500">
          {currentLock.message}
        </p>
        {subscription?.blocked_reason && (
          <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-brand-red">
            {subscription.blocked_reason}
          </p>
        )}
        <button onClick={signOut} className="btn-primary mt-6 w-full justify-center">
          Sign out
        </button>
      </div>
    </div>
  )
  return <>{children}</>
}

function SuperAdminRoute({ children }: { children: React.ReactNode }) {
  const { profile, loading } = useAuth()
  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-white">
      <div className="text-center">
        <div className="animate-spin w-10 h-10 border-4 border-brand-green border-t-transparent rounded-full mx-auto mb-3" />
        <p className="text-slate-500 text-sm">Loading...</p>
      </div>
    </div>
  )
  if (profile?.role !== 'super_admin') return <Navigate to="/" replace />
  return <>{children}</>
}

// Shown for the moment a screen's own chunk is being fetched. Deliberately the
// same spinner ProtectedRoute already uses while the session loads, so moving
// between screens looks no different than it did when everything was in one
// bundle.
function RouteFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-white">
      <div className="animate-spin w-8 h-8 border-4 border-brand-green border-t-transparent rounded-full" />
    </div>
  )
}

function AppRoutes() {
  const { user, profile } = useAuth()
  return (
    <Suspense fallback={<RouteFallback />}>
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
      <Route path="/register" element={user ? <Navigate to="/" replace /> : <Register />} />
      <Route path="/forgot-password" element={user ? <Navigate to="/" replace /> : <ForgotPassword />} />
      <Route path="/privacy" element={<PrivacyPolicy />} />
      <Route path="/account-deletion" element={<AccountDeletion />} />
      <Route path="/choose-plan" element={user ? <SubscriptionPlans /> : <Navigate to="/register" replace />} />
      <Route path="/subscription-checkout" element={user ? <SubscriptionCheckout /> : <Navigate to="/login" replace />} />
      {/* The super admin has a frame of its own (sa/SuperAdminLayout), from the
          design canvas. The older addresses still work: each sends the admin
          to the page that took its job over. */}
      <Route element={<ProtectedRoute><SuperAdminRoute><SuperAdminLayout /></SuperAdminRoute></ProtectedRoute>}>
        <Route path="/super-admin" element={<SuperAdminOverview />} />
        <Route path="/super-admin/approvals" element={<SuperAdminApprovals />} />
        <Route path="/super-admin/customers" element={<SuperAdminCustomers />} />
        <Route path="/super-admin/customers/:ownerId" element={<SuperAdminCustomer />} />
        <Route path="/super-admin/plans" element={<SuperAdminPlans />} />
        <Route path="/super-admin/messages" element={<SuperAdminMessages />} />
        <Route path="/super-admin/sms" element={<SuperAdminSms />} />
        <Route path="/super-admin/support" element={<SuperAdminSupport />} />
        <Route path="/super-admin/reports" element={<SuperAdminReports />} />
        <Route path="/super-admin/finance" element={<SuperAdminFinance />} />
        <Route path="/super-admin/activity" element={<SuperAdminActivity />} />
        <Route path="/super-admin/settings" element={<SuperAdminSettingsPage />} />
        <Route path="/super-admin/owners" element={<Navigate to="/super-admin/customers" replace />} />
        <Route path="/super-admin/manage-owners" element={<Navigate to="/super-admin/customers" replace />} />
        <Route path="/super-admin/free-trial" element={<Navigate to="/super-admin/customers?view=trial" replace />} />
        <Route path="/super-admin/active-customers" element={<Navigate to="/super-admin/customers?view=paying" replace />} />
        <Route path="/super-admin/churned" element={<Navigate to="/super-admin/customers?view=churned" replace />} />
        <Route path="/super-admin/payments" element={<Navigate to="/super-admin/approvals?status=all&type=plan" replace />} />
        <Route path="/super-admin/notifications" element={<Navigate to="/super-admin/messages" replace />} />
      </Route>
      <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
        {/* The Dashboard is a permission like any other now, so somebody may not
            hold it - and meeting a refusal on every sign-in would read as a
            broken account. firstAllowedPath walks the access table in sidebar
            order and falls back to Support, which every role can reach, so this
            always resolves to a page that renders. */}
        <Route path="/" element={
          profile?.role === 'super_admin'
            ? <Navigate to="/super-admin" replace />
            : canReach(profile?.role, profile?.permissions, '/')
              ? <Dashboard />
              : <Navigate to={firstAllowedPath(profile?.role, profile?.permissions)} replace />
        } />
        <Route path="/balance" element={<Balance />} />
        <Route path="/balance/transfer" element={<Adjustments />} />
        <Route path="/balance/ledger" element={<AccountLedger />} />
        <Route path="/transactions/dashboard" element={<ShareholderDashboard />} />
        <Route path="/transactions/invest" element={<InvestWithdraw />} />
        <Route path="/transactions/profit" element={<ProfitWithdraw />} />
        <Route path="/transactions/loans" element={<Navigate to="/loan-management/transactions" replace />} />
        {/* Was a second mount of the same Adjustments screen, under a path the
            sidebar has never offered. Kept as a redirect in case a deep link to
            it exists; /balance/transfer is the real one. */}
        <Route path="/transactions/adjustments" element={<Navigate to="/balance/transfer" replace />} />
        <Route path="/loan-management" element={<Navigate to="/loan-management/dashboard" replace />} />
        <Route path="/loan-management/lenders" element={<LoanLenderList />} />
        <Route path="/loan-management/transactions" element={<LoanTransactions />} />
        <Route path="/loan-management/ledger" element={<LoanLedger />} />
        <Route path="/loan-management/dashboard" element={<LoanDashboard />} />
        <Route path="/expenses" element={<ExpenseDashboard />} />
        <Route path="/expenses/transactions" element={<ExpenseTransactions />} />
        <Route path="/products" element={<ProductList />} />
        <Route path="/products/update-price" element={<UpdatePrice />} />
        <Route path="/damage" element={<Navigate to="/damage/dashboard" replace />} />
        <Route path="/damage/dashboard" element={<ComingSoon />} />
        <Route path="/damage/entries" element={<ComingSoon />} />
        <Route path="/damage/receive" element={<ComingSoon />} />
        <Route path="/damage/transactions" element={<ComingSoon />} />
        <Route path="/purchase/orders" element={<PurchaseOrders />} />
        <Route path="/purchase/ledger" element={<PurchaseLedger />} />
        <Route path="/purchase/drafts" element={<DraftPurchaseOrders />} />
        <Route path="/purchase/pending-products" element={<PendingProducts />} />
        <Route path="/purchase/receive-ledger" element={<ReceiveLedger />} />
        <Route path="/purchase/payments" element={<SupplierPayments />} />
        <Route path="/purchase/suppliers" element={<SupplierDashboard />} />
        <Route path="/purchase/supplier-report" element={<SupplierReport />} />
        <Route path="/inventory" element={<Inventory />} />
        <Route path="/sales" element={<Sales />} />
        <Route path="/sales/ledger" element={<Sales />} />
        <Route path="/sales/drafts" element={<DraftSales />} />
        <Route path="/customers" element={<CustomerList />} />
        <Route path="/customers/due-received" element={<CustomerDueReceived />} />
        <Route path="/customers/ledger" element={<CustomerLedger />} />
        <Route path="/customers/dashboard" element={<CustomerDashboard />} />
        <Route path="/reports" element={<ReportSummary />} />
        <Route path="/reports/monthly" element={<MonthlyReport />} />
        <Route path="/reports/yearly" element={<YearlyReport />} />
        <Route path="/marketing" element={<Marketing />} />
        <Route path="/recycle-bin" element={<RecycleBin />} />
        <Route path="/employees" element={<EmployeeDashboard />} />
        <Route path="/employees/list" element={<EmployeeList />} />
        <Route path="/employees/transactions" element={<EmployeeTransactions />} />
        <Route path="/employees/attendance" element={<EmployeeAttendance />} />
        <Route path="/user-management" element={<Settings />} />
        <Route path="/settings" element={<Navigate to="/user-management" replace />} />
        <Route path="/transactions/shareholders" element={<ShareholderList />} />
        <Route path="/balance/wallet" element={<Wallet />} />
        <Route path="/purchase/supplier-ledger" element={<SupplierLedger />} />
        <Route path="/purchase/supplier-targets" element={<SupplierTargets />} />
        <Route path="/reports/monthly-target" element={<MonthlyTarget />} />
        <Route path="/reports/purchase-target" element={<PurchaseTarget />} />
        <Route path="/current-plan" element={<CurrentPlan />} />
        <Route path="/package/billing-history" element={<BillingHistory />} />
        <Route path="/support/tickets" element={<SupportTickets />} />
        <Route path="/support/guideline" element={<GuidelineVideos />} />
        <Route path="/marketing/buy-sms" element={<SmsPackages />} />
        <Route path="/package/sms" element={<Navigate to="/marketing/buy-sms" replace />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <LanguageProvider>
      <AuthProvider>
        <AppRoutes />
        <ConfirmDialogHost />
        <Toaster
          position="top-right"
          toastOptions={{
            style: { background: '#1e293b', color: '#fff', borderRadius: '12px', fontSize: '13px' },
            success: { style: { background: '#1D9E75' } },
            error: { style: { background: '#E24B4A' } },
          }}
        />
      </AuthProvider>
      </LanguageProvider>
    </BrowserRouter>
  )
}
