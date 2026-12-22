import { withBuffer } from './buffer.ts'
import { money, type Money } from './money.ts'
import { monthOf, periodRange, periodOf } from './period.ts'
import { perMonth, type Due } from './recurring.ts'

/** What a row says is set aside for its bill, when its price does not already say it. */
export type RowNote =
  /** This month's share, with the usual cost of a month when saving is off that pace. */
  | { readonly kind: 'ask'; readonly ask: Money; readonly usual: Money | null }
  /** Nothing until saving starts, on the first day of a later month. */
  | { readonly kind: 'later'; readonly from: string }
  | { readonly kind: 'nothing' }

export interface Row {
  readonly due: Due
  /** Only when due this month, and nothing before it was missed. Others pay from the form. */
  readonly payable: boolean
  readonly note: RowNote | null
}

/**
 * What is coming: one row for each bill, with its next due date from today on. One due this month
 * stands for the one after it too, which is saved for this month as well. What was missed is in
 * missed.ts.
 */
export function rowsOf(dues: readonly Due[], today: string): Row[] {
  const rows: Row[] = []
  for (const due of dues) {
    const listed = rows.some((row) => row.due.bill.id === due.bill.id)
    if (due.overdue || listed) continue
    const ofBill = dues.filter(({ bill }) => bill.id === due.bill.id)
    const payable = monthOf(due.due) <= monthOf(today) && !ofBill.some(({ overdue }) => overdue)
    rows.push({ due, payable, note: noteOf(due, ofBill, today) })
  }
  return rows
}

/** The note of a bill's row, from all that is unpaid of the bill. */
function noteOf(row: Due, ofBill: readonly Due[], today: string): RowNote | null {
  // The last one listed is the one saved for. Due by the end of this month, there is none.
  const ahead = ofBill.at(-1)
  if (!ahead || ahead.due <= periodRange(periodOf(today)).last) return null
  const ask = ofBill.reduce((sum, { saving }) => sum + saving.monthly.amount, 0)
  if (ask === 0) {
    const { from } = ahead.saving
    return from > today ? { kind: 'later', from } : { kind: 'nothing' }
  }
  // A monthly bill's price says it. Another one asking all of it was added late, and says more.
  if (ask === row.price.amount && ahead.everyMonths === 1) return null
  const usual = perMonth({
    amount: withBuffer(ahead.price, ahead.buffer),
    everyMonths: ahead.everyMonths,
  })
  // The months of a year do not all round alike.
  const onPace = Math.abs(ask - usual.amount) <= 1
  return { kind: 'ask', ask: money(ask, row.price.currency), usual: onPace ? null : usual }
}
