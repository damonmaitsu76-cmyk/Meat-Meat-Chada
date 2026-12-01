import { describe, expect, it } from 'vitest'
import { groupBlocked } from './blocked.js'

const now = Date.parse('2026-12-01T03:00:00Z')
const at = (minutes) => new Date(now + minutes * 60000).toISOString()

describe('groupBlocked', () => {
  it('puts the phones of one table in one row, with the latest time they are let back in', () => {
    const groups = groupBlocked([
      { block_id: 1, table_number: 3, blocked_until: at(60) },
      { block_id: 2, table_number: 3, blocked_until: at(170) },
      { block_id: 3, table_number: 1, blocked_until: at(30) },
    ], now)
    expect(groups.map((g) => g.table)).toEqual([1, 3])
    expect(groups[1].ids).toEqual([1, 2])
    expect(groups[1].until).toBe(at(170))
  })

  it('drops blocks that have already ended', () => {
    expect(groupBlocked([{ block_id: 1, table_number: 2, blocked_until: at(-1) }], now)).toEqual([])
  })

  it('lists phones from a removed table last', () => {
    const groups = groupBlocked([
      { block_id: 1, table_number: null, blocked_until: at(10) },
      { block_id: 2, table_number: 9, blocked_until: at(10) },
    ], now)
    expect(groups.map((g) => g.table)).toEqual([9, null])
  })

  it('handles a hundred phones as at most one row per table', () => {
    const phones = Array.from({ length: 100 }, (_, i) => ({ block_id: i, table_number: (i % 12) + 1, blocked_until: at(90) }))
    expect(groupBlocked(phones, now)).toHaveLength(12)
  })
})
