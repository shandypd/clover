import { describe, expect, it } from 'vitest'
import { dueDate, payment } from '../testData.ts'
import { MAX_ENTRY, money } from './money.ts'

describe('a due date', () => {
  it('refuses another id, or merging would not find it', () => {
    expect(dueDate('car', 2).id).toBe('car:2')
    expect(() => dueDate('car', 2, { id: 'car:3' })).toThrow('has another id')
  })
})

describe('a payment', () => {
  it('refuses a zero amount, unless it cleared something', () => {
    const paidTo = (amount: number) => [{ dueId: 'car:0', amount: money(amount) }]
    const none = { amount: money(0) }
    expect(() => payment('p', { ...none, paidTo: paidTo(0) })).toThrow('Enter an amount above 0')
    const cleared = { ...none, paidTo: paidTo(5) }
    expect(payment('p', { ...cleared, towardsMissed: true }).amount).toEqual(money(0))
    expect(() => payment('p', cleared)).toThrow('Enter an amount above 0')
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
