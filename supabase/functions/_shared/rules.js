// Rules that the browser, the manage-staff Edge Function and the database all apply.
// This file is the one copy for JavaScript: the app imports it through src/lib/rules.js, and the
// Edge Function imports it directly (Supabase bundles supabase/functions/_shared with a function).
// The database repeats each rule as a CHECK constraint in supabase/sql/schema.sql, marked
// "RULE: <name>". src/lib/rules.test.js reads schema.sql and fails when the two disagree.

// Account roles. "admin" is shown as "Manager" on screen.
export const ROLES = ['staff', 'admin']

// Usernames: 3 to 30 lowercase letters, numbers, dots, dashes or underscores.
export const USERNAME_PATTERN = '^[a-z0-9._-]{3,30}$'
export const USERNAME_RE = new RegExp(USERNAME_PATTERN)

// Supabase Auth needs an email, so the username "staff1" logs in as "staff1@chada.app".
export const EMAIL_DOMAIN = 'chada.app'

export const PASSWORD_MIN = 8
export const PASSWORD_MAX = 72

// The most guests one table seats (and so the biggest online booking).
export const MAX_TABLE_SEATS = 10

// Menu categories are rows in menu_categories (managers add and rename them); only the length
// of a category's name is a rule.
export const CATEGORY_LABEL_MAX = 30
export const DISH_NAME_MAX = 80
export const GUEST_NAME_MAX = 80

// How far ahead a guest can book.
export const MAX_DAYS_AHEAD = 60

export function passwordProblem(password) {
  const length = String(password ?? '').length
  return length < PASSWORD_MIN || length > PASSWORD_MAX
    ? `The password must be ${PASSWORD_MIN} to ${PASSWORD_MAX} characters long.`
    : ''
}

export function usernameProblem(username) {
  return USERNAME_RE.test(String(username ?? ''))
    ? ''
    : 'The username must be 3 to 30 letters, numbers, dots, dashes, or underscores.'
}

export function loginEmail(username) {
  return `${String(username ?? '').trim().toLowerCase()}@${EMAIL_DOMAIN}`
}
