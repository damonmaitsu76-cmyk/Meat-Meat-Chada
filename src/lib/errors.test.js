import { describe, expect, it } from 'vitest'
import { friendlyError, staffError, STAFF_OFFLINE } from './errors.js'

describe('friendlyError', () => {
  it('keeps messages the database wrote for guests', () => {
    const error = { code: 'P0001', message: 'That time slot is no longer available' }
    expect(friendlyError(error)).toBe('That time slot is no longer available')
  })

  it('hides schema and function names', () => {
    const text = friendlyError({
      code: 'PGRST202',
      message: 'Could not find the function public.submit_refill_request(p_client_token) in the schema cache',
    })
    expect(text).not.toMatch(/function|schema|public\./i)
    expect(text).toMatch(/Something went wrong/)
  })

  it('explains a dropped connection', () => {
    expect(friendlyError({ code: '', message: 'TypeError: Failed to fetch' })).toMatch(/internet connection/)
  })

  it('is empty when there is no error', () => {
    expect(friendlyError(null)).toBe('')
    expect(friendlyError(undefined)).toBe('')
  })
})

describe('staffError', () => {
  it('turns the browser\'s network failure into a plain sentence', () => {
    expect(staffError({ message: 'TypeError: Failed to fetch' })).toBe(STAFF_OFFLINE)
    expect(staffError({ name: 'FunctionsFetchError', message: 'Failed to send a request to the Edge Function' })).toBe(STAFF_OFFLINE)
    expect(staffError({ message: 'Load failed' })).toBe(STAFF_OFFLINE) // Safari
  })

  it('keeps the database\'s own words for staff', () => {
    expect(staffError({ code: '23505', message: 'Table 4 already exists.' })).toBe('Table 4 already exists.')
  })

  it('drops a leading "TypeError:" from anything else', () => {
    expect(staffError(new Error('Something broke'))).toBe('Something broke')
    expect(staffError({ message: 'TypeError: x is undefined' })).toBe('x is undefined')
  })

  it('is empty when there is no error', () => {
    expect(staffError(null)).toBe('')
  })
})
