import { describe, expect, it } from 'vitest'
import { dayBeforeThis, periodShort } from './format.ts'

describe('formatting', () => {
  it('knows the day before, across months and years', () => {
    expect(dayBeforeThis('2026-12-19')).toBe('2026-12-18')
    expect(dayBeforeThis('2027-01-01')).toBe('2026-12-31')
  })

  it('names a month, with its year only when that is not this one', () => {
    const today = '2026-12-19'
    expect(periodShort({ kind: 'month', year: 2026, month: 11 }, today)).toBe('November')
    expect(periodShort({ kind: 'month', year: 2027, month: 1 }, today)).toBe('January 2027')
  })
})
