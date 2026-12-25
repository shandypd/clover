import { describe, expect, it } from 'vitest'
import { BillLife, bill, dueDate, payment, records } from '../testData.ts'
import { setAside } from './dues.ts'
import { missedOf, owedInAll } from './missed.ts'
import { money } from './money.ts'

const monthly = (amount: number, due: string) => ({ amount: money(amount), everyMonths: 1, due })
const yearly = (amount: number, due: string) => ({ amount: money(amount), everyMonths: 12, due })

describe('the due dates', () => {
  it('keep the last day of the month through a short one', () => {
    const rent = new BillLife(monthly(100, '2027-01-31'), '2027-01-01')
    rent.pay('2027-01-31')
    expect(rent.dues('2027-01-31')).toEqual([['2027-02-28', 100]])
    rent.pay('2027-02-28')
    expect(rent.dues('2027-02-28')).toEqual([['2027-03-31', 100]])
  })

  it('count from the due date, not from the day paid', () => {
    const car = new BillLife(yearly(1_200, '2027-05-15'), '2026-12-18')
    car.pay('2026-12-18')
    expect(car.dues('2026-12-18')).toEqual([['2028-05-15', 1_200]])
  })

  it('stop after the end', () => {
    const gym = new BillLife({ ...monthly(100, '2026-12-20'), endDate: '2026-12-31' }, '2026-12-18')
    expect(gym.dues('2026-12-18')).toEqual([['2026-12-20', 100]])
    gym.edit('2026-12-18', { endDate: '2026-12-01' })
    expect(gym.dues('2026-12-18')).toEqual([])
  })
})

describe('what to set aside', () => {
  it('for a bill paid on its day is its price', () => {
    const netflix = new BillLife(monthly(186_000, '2026-12-15'), '2026-12-01')
    netflix.pay('2026-12-15')
    expect(netflix.figures('2026-12-21')).toEqual([186_000, 186_000])
  })

  it('for a car tax added today is spread over the 6 months before June', () => {
    const car = new BillLife(yearly(2_400_000, '2027-06-15'), '2026-12-21')
    expect(car.figures('2026-12-21')).toEqual([400_000, 400_000])
    expect(car.figures('2027-05-31')).toEqual([400_000, 2_400_000])
    // In June it is due, and the next one is saved for as if it were paid on time.
    expect(car.figures('2027-06-01')).toEqual([200_000, 2_600_000])
  })

  it('for insurance paid in March counts from then, 10 of 12 months by December', () => {
    const insurance = new BillLife(yearly(3_000_000, '2027-03-01'), '2026-12-21', '2026-03-01')
    expect(insurance.figures('2026-12-21')).toEqual([250_000, 2_500_000])
  })

  it('rounds each month up, and the last takes what is left, so they add up to the price', () => {
    const quarterly = { amount: money(1_000_000), everyMonths: 3, due: '2027-03-10' }
    const water = new BillLife(quarterly, '2026-12-21')
    expect(water.figures('2026-12-21')).toEqual([333_334, 333_334])
    expect(water.figures('2027-01-31')).toEqual([333_333, 666_667])
    expect(water.figures('2027-02-28')).toEqual([333_333, 1_000_000])
  })

  it('counts every missed one in full, and saves for the next as if they were paid', () => {
    const missed = new BillLife(monthly(100_000, '2026-10-05'), '2026-09-20')
    expect(missed.figures('2026-12-21')).toEqual([100_000, 400_000])
    expect(missed.plan('2026-12-21').dues.map(({ due, overdue }) => [due, overdue])).toEqual([
      ['2026-10-05', true],
      ['2026-11-05', true],
      ['2026-12-05', true],
      ['2027-01-05', false],
    ])
  })

  it('pauses after a year paid at once, until the month before the next one', () => {
    const internet = new BillLife(monthly(400_000, '2026-12-20'), '2026-12-18')
    internet.pay('2026-12-18', { months: 12, amount: 4_000_000 })
    expect(internet.dues('2026-12-18')).toEqual([['2027-12-20', 400_000]])
    expect(internet.figures('2027-10-31')).toEqual([0, 0])
    expect(internet.figures('2027-11-01')).toEqual([400_000, 400_000])
  })

  it('leaves out a deleted bill, and one whose due dates are lost', () => {
    const gone = { ...bill('gone'), deletedAt: 2 }
    const all = records({ bills: [gone, bill('lost')], dues: [dueDate('gone')] })
    expect(setAside(all, '2026-12-18').dues).toEqual([])
  })
})

it('the bills that were missed: the one waiting longest first, then by name, with the sum', () => {
  const one = (id: string, name: string, due: string) => ({
    bill: bill(id, { name, everyMonths: 1, dayOfMonth: 5 }),
    due: dueDate(id, 0, { due, amount: money(100), everyMonths: 1 }),
  })
  const all = [
    one('c', 'Music', '2026-12-05'),
    one('b', 'Gym', '2026-12-05'),
    one('a', 'Water', '2026-11-05'),
    one('d', 'Today', '2026-12-18'),
  ]
  const some = records({
    bills: all.map((each) => each.bill),
    dues: all.map((each) => each.due),
    payments: [payment('p', { billId: 'a', paidTo: [{ dueId: 'a:0', amount: money(40) }] })],
  })
  const missed = missedOf(setAside(some, '2026-12-18').dues)
  expect(missed.map(({ bill: { name }, dues, owed }) => [name, dues.length, owed.amount])).toEqual([
    ['Water', 2, 6_000_060],
    ['Gym', 1, 100],
    ['Music', 1, 100],
  ])
  expect(owedInAll(missed)).toEqual(money(6_000_260))
})
