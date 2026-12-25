import { describe, expect, it } from 'vitest'
import { bill, dueDate, records } from '../testData.ts'
import { biggestAsks, rowsOf } from './dueRows.ts'
import { setAside } from './dues.ts'
import { money } from './money.ts'
import type { RecordSet } from './records.ts'

const TODAY = '2026-12-18'

/** A bill due next on a day. */
const due = (id: string, day: string, amount: number, everyMonths = 1) => ({
  bills: [bill(id, { name: id, amount: money(amount), everyMonths, dayOfMonth: 20 })],
  dues: [dueDate(id, 0, { due: day, amount: money(amount), everyMonths })],
})
const all = (some: readonly Pick<RecordSet, 'bills' | 'dues'>[]) =>
  records({ bills: some.flatMap(({ bills }) => bills), dues: some.flatMap(({ dues }) => dues) })
const rowsFor = (...some: Pick<RecordSet, 'bills' | 'dues'>[]) =>
  rowsOf(setAside(all(some), TODAY).dues, TODAY)

describe('which bills are marked to pay now', () => {
  it('marks one due this month, and not a later one', () => {
    const rows = rowsFor(
      due('internet', '2026-12-20', 100),
      due('insurance', '2027-03-20', 100, 12),
    )
    expect(rows.map(({ due, payNow }) => [due.bill.id, payNow])).toEqual([
      ['internet', true],
      ['insurance', false],
    ])
  })

  it('does not mark one with a missed payment, which is paid first, above', () => {
    const missed = due('missed', '2026-11-20', 100)
    expect(rowsFor(missed).map(({ due, payNow }) => [due.due, payNow])).toEqual([
      ['2026-12-20', false],
    ])
  })
})

describe('the rows', () => {
  it('show a bill due this month once, with the one after it folded in', () => {
    const monthly = due('monthly', '2026-12-20', 100)
    expect(rowsFor(monthly).map(({ due }) => due.due)).toEqual(['2026-12-20'])
  })
})

describe('the bills that ask the most this month', () => {
  const named = (...some: Pick<RecordSet, 'bills' | 'dues'>[]) => {
    const { named, others } = biggestAsks(setAside(all(some), TODAY).dues)
    return [...named.map(({ bill: { name }, monthly }) => [name, monthly.amount]), others]
  }
  const next = (id: string, amount: number) => due(id, '2027-01-20', amount)
  const three = [next('Rent', 900), next('Internet', 400), next('Water', 300)]

  it('names the three biggest and adds up the rest', () => {
    expect(named(next('Cloud', 45), ...three, next('Music', 55))).toEqual([
      ['Rent', 900],
      ['Internet', 400],
      ['Water', 300],
      { count: 2, monthly: money(100) },
    ])
  })

  it('names all four, and those that ask the same by name', () => {
    expect(named(next('Gym', 300), ...three)).toEqual([
      ['Rent', 900],
      ['Internet', 400],
      ['Gym', 300],
      ['Water', 300],
      null,
    ])
  })

  it('counts a bill with missed ones once, for what this month asks', () => {
    expect(named(due('Music', '2026-10-20', 55))).toEqual([['Music', 55], null])
  })
})
