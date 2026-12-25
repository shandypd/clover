import { sumOf, type Due } from './dues.ts'
import { money, type Money } from './money.ts'
import { monthOf } from './period.ts'
import type { Bill } from './records.ts'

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

/** What one bill adds to this month's set-aside. */
export interface Asking {
  readonly bill: Bill
  readonly monthly: Money
}

export interface Biggest {
  /** The bills that ask the most, biggest first. */
  readonly named: readonly Asking[]
  /** The rest taken together, when there is more than one of them. */
  readonly others: { readonly count: number; readonly monthly: Money } | null
}

const NAMED = 3

/**
 * The bills that take the most of this month's set-aside, from what each asks this month, so that
 * they add up to it. A bill that asks nothing is left out.
 */
export function biggestAsks(dues: readonly Due[]): Biggest {
  // A bill comes once: only its due date after this month is still saved for.
  const all = dues
    .filter(({ saving }) => saving.monthly.amount > 0)
    .map(({ bill, saving }): Asking => ({ bill, monthly: saving.monthly }))
    .sort(
      (a, b) =>
        b.monthly.amount - a.monthly.amount ||
        a.bill.name.localeCompare(b.bill.name) ||
        a.bill.id.localeCompare(b.bill.id),
    )
  // "1 other" would take the room its name needs, so that one is named too.
  if (all.length <= NAMED + 1) return { named: all, others: null }
  const rest = all.slice(NAMED)
  return {
    named: all.slice(0, NAMED),
    others: { count: rest.length, monthly: money(sumOf(rest, ({ monthly }) => monthly.amount)) },
  }
}
