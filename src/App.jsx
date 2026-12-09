import { lazy, Suspense, useEffect } from 'react'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import RequireAuth from './auth/RequireAuth.jsx'
import { ADMIN_ROLES, STAFF_ROLES } from './auth/roles.js'
import { Skeleton } from './components/ui.jsx'
import { currentSide, siteUrl } from './lib/hosts.js'
import QRMenu from './pages/customer/QRMenu.jsx'
import Reserve from './pages/customer/Reserve.jsx'
import Forbidden from './pages/Forbidden.jsx'
import Landing from './pages/Landing.jsx'
import { PrivacyPolicy, Terms } from './pages/Legal.jsx'

// Guests load only the guest pages. Every staff page (and the chart library behind Reports, the
// QR code and CSV libraries behind Tables and Import) is fetched the first time it is opened.
const Login = lazy(() => import('./pages/staff/Login.jsx'))
const StaffLayout = lazy(() => import('./pages/staff/StaffLayout.jsx'))
const Dashboard = lazy(() => import('./pages/staff/Dashboard.jsx'))
const RequestQueue = lazy(() => import('./pages/staff/RequestQueue.jsx'))
const Reservations = lazy(() => import('./pages/staff/Reservations.jsx'))
const MenuManagement = lazy(() => import('./pages/staff/MenuManagement.jsx'))
const TableManagement = lazy(() => import('./pages/staff/TableManagement.jsx'))
const ImportData = lazy(() => import('./pages/staff/ImportData.jsx'))
const Reports = lazy(() => import('./pages/staff/Reports.jsx'))
const StaffAccounts = lazy(() => import('./pages/staff/StaffAccounts.jsx'))
const Settings = lazy(() => import('./pages/staff/Settings.jsx'))
// The design fixture exists in development only; a production build leaves it out entirely.
const DesignFixture = import.meta.env.DEV ? lazy(() => import('./pages/DesignFixture.jsx')) : null

function Message({ title, text, children }) {
  return (
    <main className="center-screen">
      <h1>{title}</h1>
      <p>{text}</p>
      {children}
    </main>
  )
}

// Opens the same page on the other address. It is a full page load, because it is another site.
function GoTo({ base }) {
  const { pathname, search, hash } = useLocation()
  useEffect(() => {
    window.location.replace(`${base}${pathname}${search}${hash}`)
  }, [base, pathname, search, hash])
  return (
    <main className="center-screen">
      <p>Opening the right page…</p>
    </main>
  )
}

export default function App() {
  // 'staff' on the staff address, 'guest' on the main one, 'both' when the split is off
  // (local dev, pages.dev). See src/lib/hosts.js.
  const side = currentSide()
  const showGuest = side !== 'staff'
  const showStaff = side !== 'guest'

  return (
    <Suspense fallback={<Skeleton label="Loading the page" variant="page" />}>
    <Routes>
      {DesignFixture && <Route path="/__design" element={<DesignFixture />} />}

      {/* customers (no login) */}
      {showGuest ? (
        <>
          <Route path="/" element={<Landing />} />
          <Route path="/menu/:qrToken" element={<QRMenu />} />
          <Route path="/reserve" element={<Reserve />} />
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/terms" element={<Terms />} />
        </>
      ) : (
        <>
          {/* the staff address opens the staff app; a guest link that lands here moves to the main address */}
          <Route path="/" element={<Navigate to="/staff/dashboard" replace />} />
          <Route path="/menu/:qrToken" element={<GoTo base={siteUrl} />} />
          <Route path="/reserve" element={<GoTo base={siteUrl} />} />
          <Route path="/privacy" element={<GoTo base={siteUrl} />} />
          <Route path="/terms" element={<GoTo base={siteUrl} />} />
        </>
      )}

      {/* staff and managers */}
      {showStaff ? (
        <>
          <Route path="/login" element={<Login />} />
          <Route element={<RequireAuth roles={STAFF_ROLES} />}>
            <Route path="/staff" element={<StaffLayout />}>
              <Route index element={<Navigate to="dashboard" replace />} />
              <Route path="dashboard" element={<Dashboard />} />
              <Route path="requests" element={<RequestQueue />} />
              <Route path="reservations" element={<Reservations />} />
              <Route path="menu" element={<MenuManagement />} />
              {/* managers only */}
              <Route element={<RequireAuth roles={ADMIN_ROLES} />}>
                <Route path="tables" element={<TableManagement />} />
                <Route path="import" element={<ImportData />} />
                <Route path="reports" element={<Reports />} />
                <Route path="accounts" element={<StaffAccounts />} />
                <Route path="settings" element={<Settings />} />
              </Route>
            </Route>
          </Route>
        </>
      ) : (
        <>
          {/* staff-only pages are forbidden here; this page never names or links to the staff address */}
          <Route path="/login" element={<Forbidden />} />
          <Route path="/staff/*" element={<Forbidden />} />
        </>
      )}

      <Route
        path="*"
        element={(
          <Message title="Page not found" text="That address does not exist. To see the menu, scan the QR code on your table.">
            <Link className="btn" to="/">Go to the home page</Link>
          </Message>
        )}
      />
    </Routes>
    </Suspense>
  )
}
