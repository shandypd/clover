import { describe, expect, it } from 'vitest'
import { bill, payment, records, settings } from '../testData.ts'
import { bufferOf, withBuffer } from './buffer.ts'
import { rowsOf } from './dueRows.ts'
import { missedOf } from './missed.ts'
import { money } from './money.ts'
import type { Payment, Recurring } from './records.ts'
import { setAside } from './recurring.ts'

/** 6.000.000 a year, last paid in May, so that December is the 8th of its 12 months. */
const carTax = bill('car', { firstDue: '2026-05-15', startDate: '2026-05-15' })
const paid = (overrides: Partial<Payment> = {}) =>
  payment('paid', { billId: 'car', due: '2026-05-15', date: '2026-05-15', ...overrides })

/** A monthly bill of 400.000. */
const internet = (firstDue: string, overrides: Partial<Recurring> = {}) =>
  bill('net', {
    amount: money(400_000),
    everyMonths: 1,
    startDate: firstDue,
    firstDue,
    ...overrides,
  })

const figures = (
  recurring: Recurring[],
  payments: Payment[],
  buffer: number,
  today = '2026-12-22',
) => {
  const all = records({ recurring, payments, settings: [settings(buffer)] })
  const { monthly, shouldHave } = setAside(all, today)
  return [monthly.amount, shouldHave.amount]
}

describe('which buffer counts', () => {
  it.each([
    ['the default one', null, 10],
    ['its own', 15, 15],
    ['none, although there is a default one', 0, 0],
  ])('%s', (_, buffer, expected) => {
    expect(bufferOf({ buffer }, [settings(10)])).toBe(expected)
  })

  it('none while nothing is set', () => {
    expect(bufferOf({ buffer: null }, [])).toBe(0)
  })
})

it('rounds up, and stays whole for the largest amount', () => {
  expect(withBuffer(money(333), 10)).toEqual(money(367))
  expect(withBuffer(money(400_000), 0)).toEqual(money(400_000))
  expect(withBuffer(money(10_000_000_000_000), 100)).toEqual(money(20_000_000_000_000))
})

describe('what to set aside', () => {
  it('counts a buffer as if it had always been there, so the target grows at once', () => {
    expect(figures([carTax], [paid()], 0)).toEqual([500_000, 4_000_000])
    expect(figures([carTax], [paid()], 10)).toEqual([550_000, 4_400_000])
    expect(figures([carTax], [paid()], 20)).toEqual([600_000, 4_800_000])
  })

  it('has the price and the buffer by the end of the month before it is due, and until it is paid', () => {
    expect(figures([carTax], [paid()], 10, '2027-04-30')).toEqual([550_000, 6_600_000])
    // The next one is saved for from May on.
    expect(figures([carTax], [paid()], 10, '2027-05-20')).toEqual([550_000, 7_150_000])
  })

  it('counts one due this month and the next one, each with the buffer', () => {
    const due = internet('2026-12-28')
    expect(figures([due], [], 0)).toEqual([400_000, 800_000])
    expect(figures([due], [], 10)).toEqual([440_000, 880_000])
  })

  it('lets a bill have its own, or none', () => {
    const own = { ...carTax, buffer: 15 }
    expect(figures([own], [paid()], 10)).toEqual([575_000, 4_600_000])
    expect(figures([{ ...carTax, buffer: 0 }], [paid()], 10)).toEqual([500_000, 4_000_000])
  })
})

describe('paying another amount', () => {
  const pay = (date: string, amount: number, setsPrice: boolean) =>
    payment('next', {
      billId: 'car',
      due: '2027-05-15',
      date,
      createdAt: Date.parse(`${date}T12:00:00`),
      amount: money(amount),
      setsPrice,
    })

  it.each([
    ['on time, kept', '2027-05-15', 6_300_000, true, 577_500],
    ['on time, once', '2027-05-15', 6_300_000, false, 550_000],
    // May already asked 550.000, and the 11 months after it ask the rest.
    ['late, kept', '2027-06-03', 6_300_000, true, 580_000],
    ['late and less, kept', '2027-06-03', 5_700_000, true, 520_000],
    ['late, once', '2027-06-03', 6_300_000, false, 550_000],
  ])('%s', (_, date, amount, setsPrice, monthly) => {
    const payments = [paid(), pay(date, amount, setsPrice)]
    expect(figures([carTax], payments, 10, date)[0]).toBe(monthly)
  })
})

describe('the rows', () => {
  const row = (one: Recurring, payments: Payment[], today = '2026-12-22') => {
    const all = records({ recurring: [one], payments, settings: [settings(10)] })
    const [first] = rowsOf(setAside(all, today).dues, today)
    return { price: first?.due.price.amount, buffer: first?.due.buffer, note: first?.note }
  }

  it('show the real price, the buffer, and what the month asks', () => {
    expect(row(carTax, [paid()])).toEqual({
      price: 6_000_000,
      buffer: 10,
      note: { kind: 'ask', ask: money(550_000), usual: null },
    })
    // The price of a monthly bill no longer says it.
    expect(row(internet('2027-01-05', { startDate: '2026-12-05' }), [])).toEqual({
      price: 400_000,
      buffer: 10,
      note: { kind: 'ask', ask: money(440_000), usual: null },
    })
  })

  it('say the usual cost with the buffer too, when a bill was added late', () => {
    const late = bill('car', { startDate: '2026-12-22', firstDue: '2027-02-15' })
    expect(row(late, []).note).toEqual({
      kind: 'ask',
      ask: money(3_300_000),
      usual: money(550_000),
    })
  })

  it('owe the real price of what was missed', () => {
    const all = records({ recurring: [internet('2026-12-10')], settings: [settings(10)] })
    expect(missedOf(setAside(all, '2026-12-22').dues)[0]?.owed).toEqual(money(400_000))
  })
})
