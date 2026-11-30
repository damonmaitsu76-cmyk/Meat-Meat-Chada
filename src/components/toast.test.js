import { afterEach, describe, expect, it } from 'vitest'
import { clearToasts, dismissToast, getToasts, toast } from './toast.js'

afterEach(() => clearToasts())

describe('toast store', () => {
  it('puts the newest toast first and keeps at most three', () => {
    ;['one', 'two', 'three', 'four'].forEach((text) => toast(text))
    expect(getToasts().map((item) => item.message)).toEqual(['four', 'three', 'two'])
  })

  it('gives a toast with a button more time', () => {
    toast('plain')
    toast('with action', { action: { label: 'Undo', onClick: () => {} } })
    const [withAction, plain] = getToasts()
    expect(withAction.duration).toBeGreaterThan(plain.duration)
  })

  it('removes a dismissed toast', () => {
    const id = toast('bye')
    dismissToast(id)
    expect(getToasts()).toEqual([])
  })

  it('ignores an empty message', () => {
    expect(toast('')).toBe(0)
    expect(getToasts()).toEqual([])
  })
})
