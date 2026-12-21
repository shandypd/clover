import { describe, expect, it } from 'vitest'
import { monthAt, monthName, monthOf, periodOf, periodRange } from './period.ts'

describe('months', () => {
  it('knows the days of a month, also in a leap year', () => {
    expect(periodRange({ kind: 'month', year: 2028, month: 2 })).toEqual({
      first: '2028-02-01',
      last: '2028-02-29',
    })
  })

  it('counts across the turn of a year', () => {
    expect(monthAt(monthOf('2026-12-17') + 1)).toEqual({ kind: 'month', year: 2027, month: 1 })
    expect(monthAt(monthOf('2027-01-01') - 1)).toEqual({ kind: 'month', year: 2026, month: 12 })
  })

  it('finds the month of a day, and names it', () => {
    expect(periodOf('2026-03-05')).toEqual({ kind: 'month', year: 2026, month: 3 })
    expect(monthName(2026, 3)).toBe('March 2026')
  })
})
