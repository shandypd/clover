import { describe, expect, it } from 'vitest'
import { bill, payment, records } from '../testData.ts'
import { rowsOf } from './dueRows.ts'
import { money } from './money.ts'
import type { Payment, Recurring } from './records.ts'
import { setAside, withTerms } from './recurring.ts'

const TODAY = '2026-12-18'
const rowsFor = (...recurring: ReturnType<typeof bill>[]) =>
  rowsOf(setAside(records({ recurring }), TODAY).dues, TODAY)

describe('which bills can be paid from the list', () => {
  const internet = bill('internet', { name: 'Internet', firstDue: '2026-12-20' })
  const insurance = bill('insurance', {
    name: 'Insurance',
    firstDue: '2027-03-10',
    amount: money(3_600_000),
  })

  it('offers Pay for one due this month, and leaves a later one to its own form', () => {
    const rows = rowsFor(internet, insurance)
    expect(rows.map(({ due, payable }) => [due.bill.id, payable])).toEqual([
      ['internet', true],
      ['insurance', false],
    ])
  })

  it('offers Pay for a missed one only, not for the one after it', () => {
    const missed = bill('missed', { name: 'Missed', firstDue: '2026-11-10', everyMonths: 1 })
    const rows = rowsFor(missed)
    expect(rows.slice(0, 2).map(({ due, payable }) => [due.due, due.overdue, payable])).toEqual([
      ['2026-11-10', true, true],
      ['2026-12-10', true, false],
    ])
    expect(rows.slice(2).some(({ payable }) => payable)).toBe(false)
  })
})

describe('the rows', () => {
  it('show a bill due this month once, with the one after it folded in', () => {
    const monthly = bill('monthly', { name: 'Monthly', firstDue: '2026-12-20', everyMonths: 1 })
    expect(rowsFor(monthly).map(({ due }) => due.due)).toEqual(['2026-12-20'])
  })
})

describe('what a row says is set aside, on 18 December 2026', () => {
  const added = (id: string, name: string, firstDue: string, amount: number, months: number) =>
    bill(id, { name, startDate: TODAY, firstDue, amount: money(amount), everyMonths: months })
  const lines = (recurring: Recurring[], payments: Payment[] = [], today = TODAY) =>
    rowsOf(setAside(records({ recurring, payments }), today).dues, today).map(({ due, note }) => [
      due.bill.name,
      due.due,
      note,
    ])
  const asks = (ask: number, usual?: number) => ({
    kind: 'ask',
    ask: money(ask),
    usual: usual === undefined ? null : money(usual),
  })

  it('nothing for a monthly bill, and the usual cost beside one that is off pace', () => {
    const bills = [
      added('rent', 'Rent', '2027-01-01', 3_500_000, 1),
      added('internet', 'Internet', '2027-01-05', 400_000, 1),
      added('car', 'Car tax', '2027-06-10', 3_600_000, 12),
    ]
    const expected = [
      ['Rent', '2027-01-01', null],
      ['Internet', '2027-01-05', null],
      ['Car tax', '2027-06-10', asks(600_000, 300_000)],
    ]
    expect(lines(bills)).toEqual(expected)
    expect(lines([...bills].reverse())).toEqual(expected)
    const plan = setAside(records({ recurring: bills }), TODAY)
    expect([plan.monthly, plan.shouldHave]).toEqual([money(4_500_000), money(4_500_000)])
  })

  it('on the row that is not missed only', () => {
    const car = bill('car', {
      name: 'Car tax',
      startDate: '2026-10-01',
      firstDue: '2026-10-10',
      amount: money(3_600_000),
    })
    expect(lines([car])).toEqual([
      ['Car tax', '2026-10-10', null],
      ['Car tax', '2027-10-10', asks(300_000)],
    ])
    expect(setAside(records({ recurring: [car] }), TODAY).shouldHave).toEqual(money(4_500_000))
  })

  it('when saving starts again after paying ahead', () => {
    const internet = added('internet', 'Internet', '2026-12-25', 400_000, 1)
    const ahead = payment('ahead', {
      billId: 'internet',
      date: TODAY,
      due: '2026-12-25',
      months: 3,
      amount: money(1_200_000),
    })
    expect(lines([internet], [ahead])).toEqual([
      ['Internet', '2027-03-25', { kind: 'later', from: '2027-02-01' }],
    ])
  })

  it('never a usual cost beside one that only rounds differently', () => {
    const fee = bill('fee', {
      name: 'Fee',
      startDate: '2026-06-10',
      firstDue: '2026-06-10',
      amount: money(1_000_000),
    })
    const paid = payment('paid', {
      billId: 'fee',
      date: '2026-06-10',
      due: '2026-06-10',
      amount: money(1_000_000),
    })
    const months = ['07', '08', '09', '10', '11', '12'].map((month) => `2026-${month}-18`)
    months.push(...['01', '02', '03', '04', '05', '06'].map((month) => `2027-${month}-05`))
    const said = months.map((today) => lines([fee], [paid], today).at(-1)?.[2])
    for (const note of said) expect([asks(83_334), asks(83_333)]).toContainEqual(note)
    expect(said).toContainEqual(asks(83_333))
    expect(said).toContainEqual(asks(83_334))
  })

  it('nothing for a last payment', () => {
    const gym = { ...added('gym', 'Gym', '2026-12-25', 300_000, 1), endDate: '2026-12-31' }
    expect(lines([gym])).toEqual([['Gym', '2026-12-25', null]])
  })

  it('all of it, and the usual, for one added too late to spread', () => {
    expect(lines([added('car', 'Car', '2027-01-20', 2_400_000, 12)])).toEqual([
      ['Car', '2027-01-20', asks(2_400_000, 200_000)],
    ])
  })

  it('that there is nothing this month after a price cut', () => {
    const car = bill('car', {
      name: 'Car',
      startDate: '2026-06-01',
      firstDue: '2027-05-15',
      amount: money(6_000_000),
    })
    const terms = { amount: money(1_000_000), everyMonths: 12 }
    const cheaper = withTerms(car, [], '2027-05-15', terms, 'new', TODAY)
    expect(lines([cheaper])).toEqual([['Car', '2027-05-15', { kind: 'nothing' }]])
  })
})
