import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider, createBrowserRouter } from 'react-router-dom'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/figtree'
import './styles/fonts.css'
import './styles/tokens.css'
import './styles/global.css'
import './styles/shared.css'
import './styles/components.css'
// Every screen's stylesheet loads here, in this order, before the ticket system below. The staff
// pages load their code only when opened (see App.jsx), but their styles must not: a stylesheet
// that arrived later would come after the ticket system and undo it (washed-out login, cramped nav).
import './styles/staff.css'
import './pages/customer/QRMenu.css'
import './pages/customer/Reserve.css'
import './components/Modal.css'
import './pages/staff/Dashboard.css'
import './pages/staff/ImportData.css'
import './pages/staff/MenuManagement.css'
import './pages/staff/Reports.css'
import './pages/staff/RequestQueue.css'
import './pages/staff/Reservations.css'
import './pages/staff/Settings.css'
import './pages/staff/StaffAccounts.css'
import './pages/staff/TableManagement.css'
import './pages/Blocked.css'
import './pages/Landing.css'
import './pages/Legal.css'
import App from './App.jsx'
import DialogHost from './components/DialogHost.jsx'
import ErrorBoundary, { NeedsConfig } from './components/ErrorBoundary.jsx'
import Toaster from './components/Toaster.jsx'
import AuthProvider from './auth/AuthProvider.jsx'
import { currentSide } from './lib/hosts.js'
import Blocked from './pages/Blocked.jsx'
// The ticket system loads last, so it restyles everything above it.
import './styles/ticket.css'
import './styles/ticket-customer.css'
import './styles/ticket-staff.css'
import './styles/motion.css'

// A data router, so a page can hold back navigation while it has unsaved changes (useBlocker,
// see Settings). The one catch-all route renders App, whose <Routes> still list every page.
const router = createBrowserRouter([
  {
    path: '*',
    element: (
      <AuthProvider>
        <App />
        <DialogHost />
        <Toaster />
      </AuthProvider>
    ),
  },
])

// On an address that is neither the guest nor the staff address, show the retired-address page
// alone: no router, no sign-in, no database calls.
createRoot(document.getElementById('root')).render(
  <StrictMode>
    {currentSide() === 'blocked' ? (
      <Blocked />
    ) : (
      <ErrorBoundary>
        <NeedsConfig>
          <RouterProvider router={router} />
        </NeedsConfig>
      </ErrorBoundary>
    )}
  </StrictMode>
)
