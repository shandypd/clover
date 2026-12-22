import { describe, expect, it } from 'vitest'
import { bill, payment, records } from '../testData.ts'
import { rowsOf } from './dueRows.ts'
import {
  countsCovered,
  countsToCorrect,
  missedOf,
  monthChoices,
  monthsPaidBy,
  owedInAll,
  toPay,
} from './missed.ts'
import { money } from './money.ts'
import type { Payment, Recurring } from './records.ts'
import { setAside, usualCost } from './recurring.ts'

const TODAY = '2026-12-18'

const monthly = (id: string, amount: number, firstDue: string, overrides = {}) =>
  bill(id, {
    name: id,
    startDate: '2026-06-01',
    firstDue,
    amount: money(amount),
    everyMonths: 1,
    ...overrides,
  })

/** One payment of what is due first of a bill, today. */
const pays = (one: Recurring, months: number, amount: number, due = one.firstDue) =>
  payment(`${one.id} ${due}`, {
    billId: one.id,
    date: TODAY,
    due,
    months,
    amount: money(amount),
  })

const planOf = (recurring: Recurring[], payments: Payment[] = []) =>
  setAside(records({ recurring, payments }), TODAY)
const figures = (recurring: Recurring[], payments: Payment[] = []) => {
  const { monthly: month, shouldHave } = planOf(recurring, payments)
  return [month.amount, shouldHave.amount]
}
const missed = (recurring: Recurring[], payments: Payment[] = []) =>
  missedOf(planOf(recurring, payments).dues).map(({ bill: one, dues, owed }) => [
    one.name,
    dues.map(({ due }) => due),
    owed.amount,
  ])
const paying = (one: Recurring, payments: Payment[] = []) => toPay(planOf([one], payments).dues)

const music = monthly('Music', 55_000, '2026-09-20')

describe('example A: three months of music missed, among other bills', () => {
  const bills = [
    monthly('Rent', 3_500_000, '2027-01-01'),
    monthly('Car tax', 3_600_000, '2027-06-10', { startDate: TODAY, everyMonths: 12 }),
    monthly('Internet', 400_000, '2026-12-22'),
    monthly('Phone plan', 100_000, '2027-01-05'),
    music,
    monthly('Cloud', 45_000, '2027-01-15'),
  ]
  const three = ['2026-09-20', '2026-10-20', '2026-11-20']

  it.each([
    ['as added', bills],
    ['in reverse', [...bills].reverse()],
  ])('stored %s: what is owed, and the figures before, halfway and after', (_, all) => {
    expect(figures(all)).toEqual([4_700_000, 5_320_000])
    expect(missed(all)).toEqual([['Music', three, 165_000]])

    const one = [pays(music, 1, 55_000)]
    expect(figures(all, one)).toEqual([4_700_000, 5_265_000])
    expect(missed(all, one)).toEqual([['Music', three.slice(1), 110_000]])

    const allThree = [pays(music, 3, 165_000)]
    expect(figures(all, allThree)).toEqual([4_700_000, 5_155_000])
    expect(missed(all, allThree)).toEqual([])
  })

  it('music keeps a row of what is coming, with Pay only once it has caught up', () => {
    const row = (payments: Payment[] = []) =>
      rowsOf(planOf(bills, payments).dues, TODAY)
        .filter(({ due }) => due.bill.id === music.id)
        .map(({ due, payable }) => [due.due, payable])
    expect(row()).toEqual([['2026-12-20', false]])
    expect(row([pays(music, 3, 165_000)])).toEqual([['2026-12-20', true]])
  })
})

describe('example B: two quarters missed', () => {
  const water = monthly('Water', 300_000, '2026-07-10', { everyMonths: 3 })

  it('one payment covers both, and asks no more this month', () => {
    expect(figures([water])).toEqual([100_000, 900_000])
    expect(paying(water)?.catchUp).toEqual([3, 6])
    expect(monthChoices(3, [3, 6])).toEqual([3, 6, 12, 24, 36])
    expect(figures([water], [pays(water, 6, 600_000)])).toEqual([100_000, 300_000])
    expect(figures([water], [pays(water, 3, 300_000)])).toEqual([100_000, 600_000])
  })
})

describe('example C: the price went up between two missed payments', () => {
  const gas = monthly('Gas', 300_000, '2026-10-20', {
    changes: [{ from: '2026-11-01', amount: money(400_000), everyMonths: 1, setAt: 1 }],
  })

  it('counts each at its own price, and later ones at the latest', () => {
    expect(missed([gas])).toEqual([['Gas', ['2026-10-20', '2026-11-20'], 700_000]])
    const pay = paying(gas)
    if (!pay) throw new Error('Nothing to pay')
    expect(pay.catchUp).toEqual([1, 2])
    const costs = [1, 2, 3].map((months) => usualCost(pay, [], months).amount)
    expect(costs).toEqual([300_000, 700_000, 1_100_000])
  })
})

describe('how many months to pay for', () => {
  it('example D: every number up to five missed, then the usual longer ones', () => {
    const five = paying(monthly('Five', 10_000, '2026-07-20'))
    expect(five?.catchUp).toEqual([1, 2, 3, 4, 5])
    expect(monthChoices(1, five?.catchUp)).toEqual([1, 2, 3, 4, 5, 6, 12, 24, 36])
  })

  it('with nothing missed, one period or more', () => {
    expect(paying(monthly('Later', 10_000, '2027-01-20'))).toMatchObject({
      due: '2027-01-20',
      catchUp: [],
    })
    expect(monthChoices(12)).toEqual([12, 24, 36])
    expect(monthChoices(1)).toEqual([1, 2, 3, 6, 12, 24, 36])
  })

  it('for a saved payment, every number it covers, and the usual ones from 1 up', () => {
    const five = monthly('Five', 10_000, '2026-07-20')
    const counts = countsCovered(five, [], pays(five, 5, 50_000))
    expect(counts).toEqual([1, 2, 3, 4, 5])
    expect(monthChoices(1, counts, 1)).toEqual([1, 2, 3, 4, 5, 6, 12, 24, 36])
    // A year corrected to 5 months keeps them in the list.
    const yearly = monthly('Yearly', 10_000, '2026-07-20', { everyMonths: 12 })
    const part = countsCovered(yearly, [], pays(yearly, 5, 5_000))
    expect(part).toEqual([5])
    expect(monthChoices(1, part, 1)).toEqual([1, 2, 3, 5, 6, 12, 24, 36])
  })

  it('for a saved payment, also those that follow it and are missed, up to one already paid', () => {
    const five = monthly('Five', 10_000, '2026-07-20')
    const four = pays(five, 4, 40_000)
    const counts = (one: Recurring, payment: Payment, ...others: Payment[]) =>
      countsToCorrect(one, [payment, ...others], payment, TODAY)
    expect(counts(five, four)).toEqual([1, 2, 3, 4, 5])
    const two = pays(five, 2, 20_000)
    expect(counts(five, two)).toEqual([1, 2, 3, 4, 5])
    expect(counts(five, two, pays(five, 1, 10_000, '2026-10-20'))).toEqual([1, 2, 3])
    // One that is unpaid before it is not among them.
    expect(counts(five, pays(five, 1, 10_000, '2026-10-20'))).toEqual([1, 2])
    expect(counts({ ...five, endDate: '2026-10-31' }, two)).toEqual([1, 2, 3, 4])
  })

  it('stops before one already paid, while what is owed counts all of them', () => {
    const paid = [pays(music, 1, 55_000, '2026-10-20')]
    expect(missed([music], paid)).toEqual([['Music', ['2026-09-20', '2026-11-20'], 110_000]])
    expect(paying(music, paid)?.catchUp).toEqual([1])
  })

  it('never more than the 120 months a payment may cover', () => {
    const old = monthly('Old', 10_000, '2015-01-20')
    expect(paying(old)?.catchUp.at(-1)).toBe(120)
    expect(monthChoices(1, paying(old)?.catchUp).at(-1)).toBe(120)
  })

  it('counts a part of a due date that is covered in part', () => {
    const odd = monthly('Odd', 100_000, '2027-01-20', { everyMonths: 5 })
    expect(usualCost({ bill: odd, due: odd.firstDue }, [], 12)).toEqual(money(240_000))
  })
})

describe('how many missed payments an amount pays', () => {
  const months = (one: Recurring, ...amounts: number[]) => {
    const pay = paying(one)
    if (!pay) throw new Error('Nothing to pay')
    return amounts.map((amount) => monthsPaidBy(pay, [], money(amount)))
  }

  it('as many as it comes to exactly, otherwise all of them', () => {
    const three = monthly('Three', 300_000, '2026-09-20')
    expect(months(three, 300_000, 600_000, 900_000, 350_000, 1_200_000)).toEqual([1, 2, 3, 3, 3])
  })

  it('each at its own price', () => {
    const gas = monthly('Gas', 300_000, '2026-10-20', {
      changes: [{ from: '2026-11-01', amount: money(400_000), everyMonths: 1, setAt: 1 }],
    })
    expect(months(gas, 300_000, 400_000, 600_000, 700_000)).toEqual([1, 2, 2, 2])
  })

  it('one period when nothing was missed', () => {
    expect(months(monthly('Later', 300_000, '2027-01-20'), 300_000, 600_000)).toEqual([1, 1])
  })
})

describe('the bills that were missed', () => {
  it('example E: not one due today', () => {
    expect(missed([monthly('Today', 10_000, TODAY)])).toEqual([])
    expect(missed([monthly('Yesterday', 10_000, '2026-12-17')])).toHaveLength(1)
  })

  it('the one waiting longest first, then by name, then by id, with the sum of all', () => {
    const bills = [
      monthly('b', 10_000, '2026-12-01', { name: 'Water' }),
      monthly('c', 20_000, '2026-12-01', { name: 'Gas' }),
      monthly('a', 30_000, '2026-12-01', { name: 'Water' }),
      monthly('d', 40_000, '2026-11-30', { name: 'Zoo' }),
    ]
    const rows = missedOf(planOf(bills).dues)
    expect(rows.map((row) => row.bill.id)).toEqual(['d', 'c', 'a', 'b'])
    expect(owedInAll(rows)).toEqual(money(100_000))
  })
})
