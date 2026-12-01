import { describe, expect, it } from 'vitest'
import { planImport } from './importRules.js'

// The menu's categories as the Import screen loads them from menu_categories.
const CATEGORIES = [
  { key: 'meats', label: 'Meats' },
  { key: 'sides', label: 'Sides' },
  { key: 'drinks', label: 'Drinks' },
  { key: 'add-on', label: 'Add-ons' },
  { key: 'rice-bowls', label: 'Rice Bowls' },
]

describe('planImport', () => {
  it('fails a row with a blank dish name', () => {
    const result = planImport('menu', [{ item_name: ' ', category: 'meats' }], new Set(), CATEGORIES)

    expect(result.records).toEqual([])
    expect(result.skipped).toEqual([])
    expect(result.failed).toHaveLength(1)
    expect(result.failed[0]).toMatchObject({ row: 1, reason: 'The dish name is blank.' })
  })

  it('fails a row with a bad category', () => {
    const result = planImport(
      'menu',
      [{ item_name: 'Pork Belly', category: 'dessert' }],
      new Set(), CATEGORIES
    )

    expect(result.records).toEqual([])
    expect(result.skipped).toEqual([])
    expect(result.failed).toHaveLength(1)
    expect(result.failed[0]).toMatchObject({
      row: 1,
      reason: "The category must be one of the menu's categories: Meats, Sides, Drinks, Add-ons, Rice Bowls.",
    })
  })

  it('accepts the add-on category', () => {
    const result = planImport(
      'menu',
      [{ item_name: ' Cheese  Ramyun ', category: 'Add-On' }],
      new Set(), CATEGORIES
    )

    expect(result.failed).toEqual([])
    expect(result.records).toEqual([
      { item_name: 'Cheese Ramyun', category: 'add-on', is_available: true },
    ])
  })

  it('accepts a category by its label, in any capitals', () => {
    const result = planImport(
      'menu',
      [
        { item_name: 'Bibimbap', category: 'rice  bowls' },
        { item_name: 'Iced Tea', category: 'DRINKS' },
      ],
      new Set(), CATEGORIES
    )

    expect(result.failed).toEqual([])
    expect(result.records.map((r) => r.category)).toEqual(['rice-bowls', 'drinks'])
  })

  it('skips a duplicate row inside the file', () => {
    const result = planImport(
      'menu',
      [
        { item_name: 'Pork Belly', category: 'meats' },
        { item_name: ' pork  belly ', category: 'MEATS' },
      ],
      new Set(), CATEGORIES
    )

    expect(result.records).toEqual([
      { item_name: 'Pork Belly', category: 'meats', is_available: true },
    ])
    expect(result.skipped).toHaveLength(1)
    expect(result.skipped[0]).toMatchObject({
      row: 2,
      reason: 'This dish appears twice in the file.',
    })
    expect(result.failed).toEqual([])
  })

  it('skips a row already in the database', () => {
    const result = planImport(
      'menu',
      [{ item_name: 'Pork Belly', category: 'meats' }],
      new Set(['pork belly|meats']), CATEGORIES
    )

    expect(result.records).toEqual([])
    expect(result.skipped).toHaveLength(1)
    expect(result.skipped[0]).toMatchObject({
      row: 1,
      reason: 'This dish is already on the menu.',
    })
    expect(result.failed).toEqual([])
  })

  it('imports a good row', () => {
    const result = planImport(
      'menu',
      [{ item_name: 'Pork Belly', category: 'meats', is_available: 'yes' }],
      new Set(), CATEGORIES
    )

    expect(result.records).toEqual([
      { item_name: 'Pork Belly', category: 'meats', is_available: true },
    ])
    expect(result.skipped).toEqual([])
    expect(result.failed).toEqual([])
  })

  it('accepts a table of 10 seats and fails one of 11', () => {
    const result = planImport(
      'tables',
      [{ table_number: '1', capacity: '10' }, { table_number: '2', capacity: '11' }],
      new Set()
    )

    expect(result.records).toEqual([{ table_number: 1, capacity: 10, is_active: true }])
    expect(result.failed).toHaveLength(1)
    expect(result.failed[0]).toMatchObject({ row: 2, reason: 'A table seats at most 10 guests.' })
  })
})
