import type { Due } from './recurring.ts'

export interface Row {
  readonly due: Due
  /** Only the oldest one unpaid, and only when missed or due this month. Others pay from the form. */
  readonly payable: boolean
}

/**
 * One row for each bill, and one for each payment that was missed. One due this month stands for the
 * one after it too, which is saved for this month as well.
 */
export function rowsOf(dues: readonly Due[], today: string): Row[] {
  const rows: Row[] = []
  for (const due of dues) {
    const listed = rows.some((row) => row.due.bill.id === due.bill.id && !row.due.overdue)
    if (listed) continue
    const oldest = !rows.some((other) => other.due.bill.id === due.bill.id)
    const soon = due.overdue || due.due.slice(0, 7) <= today.slice(0, 7)
    rows.push({ due, payable: oldest && soon })
  }
  return rows
}
