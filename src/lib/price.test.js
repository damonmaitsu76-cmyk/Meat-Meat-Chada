import { describe, expect, it } from 'vitest'
import { PRICE_PER_PERSON, peso } from './price.js'

describe('peso', () => {
  it('writes pesos with a thousands separator', () => {
    expect(peso(PRICE_PER_PERSON)).toBe('₱299')
    expect(peso(PRICE_PER_PERSON * 8)).toBe('₱2,392')
  })
})
