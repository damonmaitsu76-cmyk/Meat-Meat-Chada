import { Suspense, useCallback, useState, useSyncExternalStore } from 'react'
import { Volume2, VolumeX } from 'lucide-react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthContext.js'
import { ADMIN_ROLES, ROLE_LABEL, STAFF_ROLES } from '../../auth/roles.js'
import ErrorBoundary from '../../components/ErrorBoundary.jsx'
import Modal from '../../components/Modal.jsx'
import { withViewTransition } from '../../lib/viewTransition.js'
import { LiveStatusContext } from '../../components/liveStatus.js'
import { LiveIndicator, Skeleton } from '../../components/ui.jsx'
import { toast } from '../../components/toast.js'
import { isMuted, setMuted, subscribeMuted } from '../../lib/cues.js'
import ChangePassword from './ChangePassword.jsx'
import useRequestAlarm from './useRequestAlarm.js'
import useStaffCues from './useStaffCues.js'
import useStaffCounts from './useStaffCounts.js'
import useWakeLock from './useWakeLock.js'

const NAV = [
  { to: '/staff/dashboard', label: 'Dashboard', roles: STAFF_ROLES, daily: true },
  { to: '/staff/requests', label: 'Requests', roles: STAFF_ROLES, daily: true },
  { to: '/staff/reservations', label: 'Reservations', roles: STAFF_ROLES, daily: true },
  { to: '/staff/menu', label: 'Menu', roles: STAFF_ROLES, daily: true },
  { to: '/staff/tables', label: 'Tables & QR', roles: ADMIN_ROLES },
  { to: '/staff/import', label: 'Import', roles: ADMIN_ROLES },
  { to: '/staff/reports', label: 'Reports', roles: ADMIN_ROLES },
  { to: '/staff/accounts', label: 'Accounts', roles: ADMIN_ROLES },
  { to: '/staff/settings', label: 'Settings', roles: ADMIN_ROLES },
]

// Mutes the chimes on this device (lib/cues.js). The request alarm still rings: a table that
// is waiting must never go unheard.
function MuteButton() {
  const muted = useSyncExternalStore(subscribeMuted, isMuted)
  function flip() {
    setMuted(!muted)
    toast(muted ? 'Sounds are back on for this device.' : 'Chimes muted on this device. New requests still ring.')
  }
  return (
    <button type="button" className="btn-link staff-mute" aria-pressed={muted} aria-label={muted ? 'Turn chimes back on' : 'Mute chimes on this device'} title={muted ? 'Chimes muted' : 'Chimes on'} onClick={flip}>
      {muted ? <VolumeX size={20} aria-hidden="true" /> : <Volume2 size={20} aria-hidden="true" />}
    </button>
  )
}

function CountLabel({ item, counts }) {
  const count = item.to === '/staff/requests' ? counts.requests : item.to === '/staff/reservations' ? counts.reservations : 0
  const extra = item.to === '/staff/requests' ? 'active' : 'pending'
  return <>{item.label}{count > 0 && <span className="nav-count" aria-label={`${count} ${extra}`}> · {count}</span>}</>
}

export default function StaffLayout() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const counts = useStaffCounts()
  useRequestAlarm()
  useStaffCues()
  useWakeLock()
  const [moreOpen, setMoreOpen] = useState(false)
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [live, setLive] = useState(false)
  const reportLive = useCallback((value) => setLive(value === true), [])
  const links = NAV.filter((item) => item.roles.includes(profile.role))
  const dailyLinks = links.filter((item) => item.daily)
  const adminLinks = links.filter((item) => !item.daily)
  const inMore = adminLinks.some((item) => location.pathname.startsWith(item.to))

  async function logout() {
    await signOut()
    navigate('/login', { replace: true })
  }

  return (
    <LiveStatusContext.Provider value={reportLive}>
    <div className="staff-shell">
        <header className="staff-top">
          <span className="brand">Samgyup Chada</span>
          <span className="staff-user">
            <button type="button" className="staff-identity" aria-label={`${profile.username}: change your password`} onClick={() => setPasswordOpen(true)}>{profile.username}<span className="role"> · {ROLE_LABEL[profile.role] || profile.role}</span></button>
            <LiveIndicator live={live} />
          </span>
          <MuteButton />
          <button className="btn-link" type="button" onClick={logout}>Log out</button>
        </header>

        <nav className="staff-nav" aria-label="Staff screens">
          {links.map((item) => (
            <NavLink key={item.to} to={item.to} onClick={withViewTransition(navigate, item.to)} className={({ isActive }) => (isActive ? 'active' : '')}>
              <CountLabel item={item} counts={counts} />
            </NavLink>
          ))}
        </nav>

        {/* A page that breaks shows its error here; the masthead and the nav keep working. */}
        <main className="staff-main">
          <ErrorBoundary key={location.pathname}>
            <Suspense fallback={<Skeleton label="Loading the page" variant="rows" />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>

        <nav className={`staff-bottom-nav ${adminLinks.length ? 'has-more' : ''}`} aria-label="Daily staff screens">
          {dailyLinks.map((item) => (
            <NavLink key={item.to} to={item.to} onClick={withViewTransition(navigate, item.to)} aria-label={item.to === '/staff/requests' && counts.requests ? `Requests, ${counts.requests} active` : item.to === '/staff/reservations' && counts.reservations ? `Reservations, ${counts.reservations} pending` : item.label} className={({ isActive }) => (isActive ? 'active' : '')}>
              {item.label}{(item.to === '/staff/requests' ? counts.requests : item.to === '/staff/reservations' ? counts.reservations : 0) > 0 && <span className="nav-count"> · {item.to === '/staff/requests' ? counts.requests : counts.reservations}</span>}
            </NavLink>
          ))}
          {adminLinks.length > 0 && <button type="button" className={inMore ? 'active' : ''} aria-expanded={moreOpen} onClick={() => setMoreOpen(true)}>More</button>}
        </nav>

        {passwordOpen && <ChangePassword username={profile.username} onClose={() => setPasswordOpen(false)} />}

        {moreOpen && (
          <Modal title="More staff screens" onClose={() => setMoreOpen(false)}>
            <nav className="more-links" aria-label="More staff screens">
              {adminLinks.map((item) => (
                <NavLink key={item.to} to={item.to} onClick={(event) => { setMoreOpen(false); withViewTransition(navigate, item.to)(event) }}>{item.label}</NavLink>
              ))}
            </nav>
          </Modal>
        )}
      </div>
    </LiveStatusContext.Provider>
  )
}
