import { describe, expect, it } from 'vitest'
import { dayBeforeThis, dueDay, endText, missedText, periodShort, perText } from './format.ts'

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

  it('shows the year of a day unless it is from last month to 10 months ahead', () => {
    const today = '2026-12-21'
    const shown = (day: string) => dueDay(day, today)
    expect(shown('2026-11-01')).toBe('1 Nov')
    expect(shown('2026-12-05')).toBe('5 Dec')
    expect(shown('2027-03-10')).toBe('10 Mar')
    expect(shown('2027-10-31')).toBe('31 Oct')
    expect(shown('2027-11-15')).toBe('15 Nov 2027')
    expect(shown('2026-10-31')).toBe('31 Oct 2026')
    expect(shown('2026-03-10')).toBe('10 Mar 2026')
  })

  it('says whether a bill ended or is still to end', () => {
    const today = '2026-12-21'
    expect(endText('2026-12-20', today)).toBe('Ended 20 Dec')
    expect(endText('2026-12-21', today)).toBe('Ends today')
    expect(endText('2027-02-15', today)).toBe('Ends 15 Feb')
  })
})

it('says what time an amount is for', () => {
  expect([1, 3, 12, 24].map(perText)).toEqual([
    'per month',
    'per 3 months',
    'per year',
    'per 24 months',
  ])
})

it('says how many payments were missed, and since when, with the year from 11 months ago', () => {
  const today = '2026-12-18'
  expect(missedText(1, '2026-11-20', today)).toBe('Due 20\u00a0Nov')
  expect(missedText(3, '2026-09-20', today)).toBe('3 payments, since 20\u00a0Sept')
  expect(missedText(11, '2026-02-20', today)).toBe('11 payments, since 20\u00a0Feb')
  expect(missedText(12, '2026-01-20', today)).toBe('12 payments, since 20\u00a0Jan 2026')
})
