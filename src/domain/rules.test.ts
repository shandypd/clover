import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { bill, deleted, dueDate, payment, records } from '../testData.ts'
import { money } from './money.ts'
import type { Payment } from './records.ts'
import { mergeProblems, ruleProblems, showDate } from './rules.ts'

// Dates in messages leave out this year, so the clock stands still in 2026.
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-18T12:00:00') }))
afterEach(() => vi.useRealTimers())

describe('showDate', () => {
  it('leaves out the year only when it is this one', () => {
    expect(showDate('2026-12-18', '2026-12-19')).toBe('18 Dec')
    expect(showDate('2025-12-18', '2026-12-19')).toBe('18 Dec 2025')
    expect(showDate('', '2026-12-19')).toBe('')
  })

  it('leaves a date it cannot read as it was stored', () => {
    const odd = ['31-01-2026', '2026-13-01', '2026-02-31']
    expect(odd.map((date) => showDate(date))).toEqual(odd)
  })
})

describe('ruleProblems', () => {
  const today = '2026-12-18'
  const internet = {
    bills: [bill('r', { name: 'Internet', everyMonths: 1 })],
    dues: [dueDate('r', 0, { due: '2026-12-01', amount: money(300), everyMonths: 1 })],
  }
  const pay = (id: string, amount: number, overrides: Partial<Payment> = {}) =>
    payment(id, {
      ...{ billId: 'r', note: 'Internet', amount: money(amount) },
      paidTo: [{ dueId: 'r:0', amount: money(amount) }],
      ...overrides,
    })

  it('finds a payment dated after today', () => {
    const all = records({ ...internet, payments: [pay('next year', 300, { date: '2027-01-01' })] })
    expect(ruleProblems(all, today)).toEqual(['Internet, 1 Jan: in the future'])
  })

  it('finds what two devices paid too much between them, and not what they shared', () => {
    const paid = (...payments: Payment[]) => ruleProblems(records({ ...internet, payments }), today)
    expect(paid(pay('phone', 100), pay('laptop', 200))).toEqual([])
    expect(paid(pay('phone', 300), pay('laptop', 200), pay('gone', 300, deleted))).toEqual([
      'Internet: 200 more paid than was due',
    ])
  })

  it('finds a payment of a bill that is missing, unless it could not be read', () => {
    const all = records({ payments: [pay('a', 300, { billId: 'nowhere' })] })
    expect(ruleProblems(all, today)).toEqual(['Internet, 10 Dec: its bill is not on this device'])
    expect(ruleProblems(all, today, new Set(['nowhere']))).toEqual([])
  })

  it('finds a bill without its due dates, which would show nowhere as due', () => {
    expect(ruleProblems(records({ bills: internet.bills }), today)).toEqual([
      'Internet: its due dates are missing. Add it again.',
    ])
  })
})

describe('mergeProblems', () => {
  it('finds a payment recorded after the other device deleted the bill', () => {
    const open = records({ bills: [bill('r')] })
    const gone = records({ bills: [{ ...bill('r'), ...deleted }] })
    const paid = { payments: [payment('paid', { billId: 'r', updatedAt: 3 })] }
    const merged = { ...gone, ...paid }
    const found = ['Example car tax, 10 Dec: its bill was deleted']
    expect(mergeProblems([{ ...open, ...paid }, gone], merged)).toEqual(found)
    expect(mergeProblems([gone, { ...open, ...paid }], merged)).toEqual(found)
    // Paid since on the device that deleted it, which saving allows.
    expect(mergeProblems([merged, open], merged)).toEqual([])
    // Paid before it was deleted, which the deletion already took in.
    const before = { payments: [payment('paid', { billId: 'r' })] }
    expect(mergeProblems([{ ...open, ...before }, gone], { ...gone, ...before })).toEqual([])
  })
})
