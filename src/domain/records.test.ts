import { describe, expect, it } from 'vitest'
import { bill, payment } from '../testData.ts'
import { MAX_ENTRY, money } from './money.ts'

describe('a bill', () => {
  it('refuses prices out of the order they were set in', () => {
    const change = (setAt: number) => ({
      from: '2027-01-01',
      amount: money(1),
      everyMonths: 1,
      setAt,
    })
    // Two for the same due dates are fine: the earlier one is what the months before asked for.
    expect(bill('b', { changes: [change(1), change(2)] }).changes).toHaveLength(2)
    expect(() => bill('b', { changes: [change(2), change(1)] })).toThrow(
      'Prices must be in the order they were set',
    )
  })
})

describe('a payment', () => {
  it('refuses a zero amount, and no months', () => {
    expect(() => payment('p', { amount: money(0) })).toThrow('Enter an amount above 0')
    expect(() => payment('p', { months: 0 })).toThrow('Enter 1 month or more')
  })
})

describe('any record', () => {
  it('refuses a year typed wrong, such as 0206, even where it is a real date', () => {
    expect(() => payment('a', { date: '0206-02-01' })).toThrow('such as 31-01-2026')
    expect(() => payment('a', { date: '2201-01-01' })).toThrow('such as 31-01-2026')
    expect(payment('a', { date: '1900-01-01' }).date).toBe('1900-01-01')
  })

  it('refuses an amount too large to add up', () => {
    expect(payment('a', { amount: money(MAX_ENTRY) }).amount.amount).toBe(MAX_ENTRY)
    expect(() => payment('a', { amount: money(MAX_ENTRY + 1) })).toThrow()
  })
})
