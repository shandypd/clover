import { monthOf } from './period.ts'
import type { Due } from './recurring.ts'

export interface Row {
  readonly due: Due
  /** Due this month, and nothing before it was missed, which would be paid first. */
  readonly payNow: boolean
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
    const payNow = monthOf(due.due) <= monthOf(today) && !ofBill.some(({ overdue }) => overdue)
    rows.push({ due, payNow })
  }
  return rows
}
