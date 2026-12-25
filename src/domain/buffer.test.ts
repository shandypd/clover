import { describe, expect, it } from 'vitest'
import { BillLife, settings } from '../testData.ts'
import { bufferOf, withBuffer } from './buffer.ts'
import { rowsOf } from './dueRows.ts'
import { setAside } from './dues.ts'
import { missedOf } from './missed.ts'
import { money } from './money.ts'

/** 6.000.000 a year, last paid in May, so that December is the 8th of its 12 months. */
const carTax = () => new BillLife({}, '2026-05-15', '2026-05-15')

/** A monthly bill of 400.000. */
const internet = (due: string) =>
  new BillLife({ amount: money(400_000), everyMonths: 1, due }, '2026-12-01')

const planOf = (life: BillLife, buffer: number, today = '2026-12-22') =>
  setAside({ ...life.records(), settings: [settings(buffer)] }, today)

const figures = (life: BillLife, buffer: number, today?: string) => {
  const { monthly, shouldHave } = planOf(life, buffer, today)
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
    expect(figures(carTax(), 0)).toEqual([500_000, 4_000_000])
    expect(figures(carTax(), 10)).toEqual([550_000, 4_400_000])
    expect(figures(carTax(), 20)).toEqual([600_000, 4_800_000])
  })

  it('has the price and the buffer by the end of the month before it is due, and the price alone once missed', () => {
    expect(figures(carTax(), 10, '2027-04-30')).toEqual([550_000, 6_600_000])
    // Missed, it is 6.000.000 without its buffer. The next one is saved for from May on.
    expect(figures(carTax(), 10, '2027-05-20')).toEqual([550_000, 6_550_000])
  })

  it('counts one due this month and the next one, each with the buffer', () => {
    const due = internet('2026-12-28')
    expect(figures(due, 0)).toEqual([400_000, 800_000])
    expect(figures(due, 10)).toEqual([440_000, 880_000])
  })

  it('lets a bill have its own, or none', () => {
    const own = carTax()
    own.edit('2026-12-22', { buffer: 15 })
    expect(figures(own, 10)).toEqual([575_000, 4_600_000])
    own.edit('2026-12-22', { buffer: 0 })
    expect(figures(own, 10)).toEqual([500_000, 4_000_000])
  })
})

describe('paying another amount', () => {
  it.each([
    ['on time, kept', '2027-05-15', 6_300_000, true, 577_500],
    ['on time, once', '2027-05-15', 6_300_000, false, 550_000],
  ])('%s', (_, date, amount, setsPrice, monthly) => {
    const life = carTax()
    life.pay(date, { amount, setsPrice })
    expect(figures(life, 10, date)[0]).toBe(monthly)
  })
})

describe('the rows', () => {
  it('show the real price, and the buffer', () => {
    const [row] = rowsOf(planOf(carTax(), 10).dues, '2026-12-22')
    expect([row?.due.price, row?.due.buffer]).toEqual([money(6_000_000), 10])
  })

  it('owe the real price of what was missed', () => {
    const { dues } = planOf(internet('2026-12-10'), 10)
    expect(missedOf(dues)[0]?.owed).toEqual(money(400_000))
  })
})
