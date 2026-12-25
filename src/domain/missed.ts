import { sumOf, type Due } from './dues.ts'
import { money, type Money } from './money.ts'
import type { Bill } from './records.ts'

/** A bill with due dates that were missed, so before today and not paid. */
export interface Missed {
  readonly bill: Bill
  /** Oldest first. */
  readonly dues: readonly Due[]
  /** What is left to pay of them. */
  readonly owed: Money
}

/** One for each bill that has any, in the order of `dues`, so the one that waits longest is first. */
export function missedOf(dues: readonly Due[]): Missed[] {
  const byBill = new Map<string, Due[]>()
  for (const due of dues.filter(({ overdue }) => overdue)) {
    byBill.set(due.bill.id, [...(byBill.get(due.bill.id) ?? []), due])
  }
  return [...byBill.values()].map((ofBill) => ({
    bill: (ofBill[0] as Due).bill,
    dues: ofBill,
    owed: money(sumOf(ofBill, ({ left }) => left.amount)),
  }))
}

export const owedInAll = (missed: readonly Missed[]) =>
  money(sumOf(missed, ({ owed }) => owed.amount))
