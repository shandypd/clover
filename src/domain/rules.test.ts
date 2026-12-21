import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { bill, deleted, payment, records } from '../testData.ts'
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
  const pay = (id: string, overrides: Partial<Payment> = {}) =>
    payment(id, { billId: 'r', note: 'Internet', months: 1, ...overrides })

  it('finds a payment dated after today', () => {
    const all = records({
      recurring: [bill('r', { firstDue: '2026-12-01', everyMonths: 1 })],
      payments: [pay('next year', { date: '2027-01-01', due: '2026-12-01' })],
    })
    expect(ruleProblems(all, today)).toEqual(['Internet, 1 Jan 2027: in the future'])
  })

  it('finds a due date paid on two devices', () => {
    const on = (id: string, overrides = {}) => pay(id, { due: '2026-12-01', ...overrides })
    const all = records({
      recurring: [bill('r', { firstDue: '2026-12-01' })],
      payments: [on('phone'), on('laptop'), on('gone', deleted)],
    })
    expect(ruleProblems(all, today)).toEqual(['Internet, due 1 Dec: paid twice'])
  })

  it('finds a month paid on one device inside a year paid on the other', () => {
    const check = (firstDue: string) =>
      ruleProblems(
        records({
          recurring: [bill('r', { firstDue, everyMonths: 1 })],
          payments: [
            pay('month', { due: '2026-02-10' }),
            pay('year', { due: '2026-01-10', months: 12 }),
          ],
        }),
        today,
      )
    expect(check('2026-01-10')).toEqual(['Internet, due 10 Feb: paid twice'])
    // The next due date was moved after the year was paid, so that year covers nothing any more.
    expect(check('2026-02-10')).toEqual([])
  })

  it('finds a payment of a bill that is missing, unless it could not be read', () => {
    const all = records({ payments: [pay('a', { billId: 'nowhere', due: '2026-02-03' })] })
    expect(ruleProblems(all, today)).toEqual(['Internet, 10 Dec: its bill is not on this device'])
    expect(ruleProblems(all, today, new Set(['nowhere']))).toEqual([])
  })
})

describe('mergeProblems', () => {
  it('finds a payment recorded after the other device deleted the bill', () => {
    const open = records({ recurring: [bill('r')] })
    const gone = records({ recurring: [{ ...bill('r'), ...deleted }] })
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
