// The words for every status, in one place. Staff screens, guest screens, chips, filters and the
// reports all read from here, so a state is called the same thing everywhere.
// The database has the same lists (supabase/sql/schema.sql: the status CHECK constraints and the
// functions request_is_open and reservation_is_open). src/lib/rules.test.js keeps them equal.

// ---- Table requests ---------------------------------------------------------------------------
// sent -> accepted -> ready -> served, and any open state -> rejected (by staff).
export const REQUEST_STATUSES = ['sent', 'accepted', 'ready', 'served', 'rejected']
export const REQUEST_STEPS = ['sent', 'accepted', 'ready', 'served'] // the progress bar, in order
export const REQUEST_OPEN = ['sent', 'accepted', 'ready'] // staff still have to act
export const REQUEST_LABEL = { sent: 'Sent', accepted: 'Accepted', ready: 'Ready', served: 'Served', rejected: 'Rejected' }

// The one next step from each open state, with the button words.
export const REQUEST_NEXT = {
  sent: { status: 'accepted', label: 'Accept', bulk: 'Accept all' },
  accepted: { status: 'ready', label: 'Mark ready', bulk: 'Mark all ready' },
  ready: { status: 'served', label: 'Mark served', bulk: 'Mark all served' },
}

export const isOpenRequest = (status) => REQUEST_OPEN.includes(status)

// ---- Reservations -----------------------------------------------------------------------------
// pending  -> approved | declined | expired | cancelled_by_guest
// approved -> arrived | no_show | cancelled_by_guest | cancelled_by_staff
export const RESERVATION_STATUSES = [
  'pending', 'approved', 'arrived', 'declined', 'expired', 'cancelled_by_guest', 'cancelled_by_staff', 'no_show',
]
export const RESERVATION_OPEN = ['pending', 'approved']
export const RESERVATION_LABEL = {
  pending: 'Pending',
  approved: 'Approved',
  arrived: 'Arrived',
  declined: 'Declined',
  expired: 'Expired',
  cancelled_by_guest: 'Cancelled by guest',
  cancelled_by_staff: 'Cancelled by staff',
  no_show: 'No-show',
}

export const isOpenReservation = (status) => RESERVATION_OPEN.includes(status)

// ---- Menu categories (the list itself is a shared rule: MENU_CATEGORIES in rules.js) ---------------
export const CATEGORY_LABEL = { meats: 'Meats', sides: 'Sides', drinks: 'Drinks', 'add-on': 'Add-ons' }
export const CATEGORY_OPTIONS = Object.entries(CATEGORY_LABEL).map(([key, label]) => ({ key, label }))

// ---- Tables on the floor (derived by the database view tables_now) -----------------------------
export const TABLE_LABEL = { available: 'Available', reserved: 'Reserved', dining: 'Dining' }

// ---- Dining sessions --------------------------------------------------------------------------
export const WALK_IN_LABEL = 'Walk-in'

// ---- How each status looks as a chip (tone classes live in components.css) --------------------
export const STATUS_TONE = {
  sent: 'neutral',
  accepted: 'neutral',
  ready: 'ink',
  served: 'ok',
  rejected: 'muted',
  pending: 'warn',
  approved: 'neutral',
  arrived: 'ok',
  declined: 'muted',
  expired: 'muted',
  cancelled_by_guest: 'muted',
  cancelled_by_staff: 'muted',
  no_show: 'muted',
  reserved: 'warn',
  dining: 'ink',
}

export const STATUS_LABEL = { ...REQUEST_LABEL, ...RESERVATION_LABEL, ...TABLE_LABEL }

// ---- Activity log actors -------------------------------------------------------------------------
// activity_logs.actor says who acted: a staff account, a guest without a login, or the system.
export function actorLabel(log) {
  if (log.actor === 'system') return 'System'
  if (log.actor === 'guest') return 'Guest'
  return log.users?.username || 'Removed account'
}
