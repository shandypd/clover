import { describe, expect, it } from 'vitest'
import { bill, records } from '../testData.ts'
import { rowsOf } from './dueRows.ts'
import { money } from './money.ts'
import { setAside } from './recurring.ts'

const TODAY = '2026-12-18'
const rowsFor = (...recurring: ReturnType<typeof bill>[]) =>
  rowsOf(setAside(records({ recurring }), TODAY).dues, TODAY)

describe('which bills are marked to pay now', () => {
  const internet = bill('internet', { name: 'Internet', firstDue: '2026-12-20' })
  const insurance = bill('insurance', {
    name: 'Insurance',
    firstDue: '2027-03-10',
    amount: money(3_600_000),
  })

  it('marks one due this month, and not a later one', () => {
    const rows = rowsFor(internet, insurance)
    expect(rows.map(({ due, payNow }) => [due.bill.id, payNow])).toEqual([
      ['internet', true],
      ['insurance', false],
    ])
  })

  it('does not mark one with a missed payment, which is paid first, above', () => {
    const missed = bill('missed', { name: 'Missed', firstDue: '2026-11-20', everyMonths: 1 })
    expect(rowsFor(missed).map(({ due, payNow }) => [due.due, payNow])).toEqual([
      ['2026-12-20', false],
    ])
  })
})

describe('the rows', () => {
  it('show a bill due this month once, with the one after it folded in', () => {
    const monthly = bill('monthly', { name: 'Monthly', firstDue: '2026-12-20', everyMonths: 1 })
    expect(rowsFor(monthly).map(({ due }) => due.due)).toEqual(['2026-12-20'])
  })
})
