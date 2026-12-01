import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CATEGORY_LABEL_MAX, DISH_NAME_MAX, GUEST_NAME_MAX, MAX_DAYS_AHEAD, MAX_TABLE_SEATS, ROLES, USERNAME_PATTERN, loginEmail, passwordProblem, usernameProblem } from './rules.js'
import { REQUEST_OPEN, REQUEST_STATUSES, RESERVATION_OPEN, RESERVATION_STATUSES } from './vocab.js'

// The database repeats these rules. Reading schema.sql here keeps the two copies from drifting.
const schema = readFileSync(new URL('../../supabase/sql/schema.sql', import.meta.url), 'utf8')
const quoted = (list) => list.map((value) => `'${value}'`).join(', ')

describe('rules shared with the database', () => {
  it('caps table seats and party size at the same number', () => {
    expect(schema).toContain(`capacity     integer not null check (capacity between 1 and ${MAX_TABLE_SEATS})`)
    expect(schema).toContain(`guest_count        integer not null check (guest_count between 1 and ${MAX_TABLE_SEATS})`)
  })

  it('uses the same username pattern and roles', () => {
    expect(schema).toContain(`check (username ~ '${USERNAME_PATTERN}')`)
    expect(schema).toContain(`check (role in (${quoted(ROLES)}))`)
  })

  it('uses the same menu categories and name lengths', () => {
    expect(schema).toContain(`label        text not null check (length(trim(label)) between 1 and ${CATEGORY_LABEL_MAX})`)
    expect(schema).toContain(`if length(v_label) not between 1 and ${CATEGORY_LABEL_MAX} then`)
    expect(schema).toContain(`check (length(trim(item_name)) between 1 and ${DISH_NAME_MAX})`)
    expect(schema).toContain(`check (length(trim(customer_name)) between 1 and ${GUEST_NAME_MAX})`)
    expect(schema).toContain(`local_now()::date + ${MAX_DAYS_AHEAD}`)
  })

  it('agrees on the status vocabularies', () => {
    expect(schema).toContain(`check (status in (${quoted(REQUEST_STATUSES)}))`)
    expect(schema.replace(/\s+/g, ' ')).toContain(`check (status in (${quoted(RESERVATION_STATUSES)}))`)
    expect(schema).toContain(`select p_status in (${quoted(REQUEST_OPEN)})`)
    expect(schema).toContain(`select p_status in (${quoted(RESERVATION_OPEN)})`)
  })
})

describe('account helpers', () => {
  it('checks usernames and passwords', () => {
    expect(usernameProblem('staff.1')).toBe('')
    expect(usernameProblem('St')).not.toBe('')
    expect(passwordProblem('12345678')).toBe('')
    expect(passwordProblem('short')).not.toBe('')
  })

  it('builds the login email', () => {
    expect(loginEmail('  Staff1 ')).toBe('staff1@chada.app')
  })
})
