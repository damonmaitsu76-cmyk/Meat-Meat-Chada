import { afterEach, describe, expect, it, vi } from 'vitest'
import { newToken } from './token.js'

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('newToken', () => {
  it('returns a version 4 UUID', () => {
    expect(newToken()).toMatch(UUID_V4)
  })

  it('does not repeat', () => {
    const tokens = new Set(Array.from({ length: 200 }, () => newToken()))
    expect(tokens.size).toBe(200)
  })

  it('still works where crypto.randomUUID is missing (plain http pages)', () => {
    const real = globalThis.crypto
    vi.stubGlobal('crypto', { getRandomValues: (array) => real.getRandomValues(array) })
    expect(newToken()).toMatch(UUID_V4)
  })
})

// A tiny stand-in for localStorage / sessionStorage. broken: every call throws, like a
// browser with storage turned off.
function fakeStorage({ broken = false } = {}) {
  const data = new Map()
  const fail = () => { throw new Error('storage refused') }
  return {
    data,
    getItem: broken ? fail : (key) => (data.has(key) ? data.get(key) : null),
    setItem: broken ? fail : (key, value) => { data.set(key, String(value)) },
  }
}

// token.js remembers the id once worked out, so each case loads it fresh.
async function loadToken(local, session) {
  vi.resetModules()
  vi.stubGlobal('localStorage', local)
  vi.stubGlobal('sessionStorage', session)
  return import('./token.js')
}

describe('getDeviceId', () => {
  it('keeps the id in localStorage, so the next visit is the same phone', async () => {
    const local = fakeStorage()
    const first = (await loadToken(local, fakeStorage())).getDeviceId()
    const again = (await loadToken(local, fakeStorage())).getDeviceId()
    expect(first).toMatch(UUID_V4)
    expect(again).toBe(first)
  })

  it('falls back to sessionStorage when localStorage refuses, so a reload is still the same phone', async () => {
    const session = fakeStorage()
    const first = (await loadToken(fakeStorage({ broken: true }), session)).getDeviceId()
    const reloaded = (await loadToken(fakeStorage({ broken: true }), session)).getDeviceId()
    expect(session.data.get('chada-device')).toBe(first)
    expect(reloaded).toBe(first)
  })

  it('still gives an id with no storage at all, and the same one for the rest of the page', async () => {
    const token = await loadToken(fakeStorage({ broken: true }), fakeStorage({ broken: true }))
    const id = token.getDeviceId()
    expect(id).toMatch(UUID_V4)
    expect(token.getDeviceId()).toBe(id)
  })
})
