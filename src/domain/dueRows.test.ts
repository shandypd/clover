import { describe, expect, it } from 'vitest'
import { bill, records } from '../testData.ts'
import { rowsOf } from './dueRows.ts'
import { money } from './money.ts'
import { setAside } from './recurring.ts'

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
