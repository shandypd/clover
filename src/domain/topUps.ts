import { money, type Money } from './money.ts'
import { monthOf } from './period.ts'
import type { Payment } from './records.ts'
import { covers } from './rules.ts'

/**
 * Payments towards what was missed. Each is for any amount. Together they come off what was missed, the
 * oldest first, which `settledOf` in recurring.ts works out each time. So correcting, deleting or
 * merging one leaves the right amount to pay. None pays what was missed after it, or two devices that
 * each record the same payment would hide a later bill.
 */

export const isTopUp = (payment: Payment) => payment.missed !== undefined

/** What a top-up takes off what was missed when it was paid. */
export const countsFor = ({ amount, waived }: Payment) => amount.amount + (waived?.amount ?? 0)

/** What the user knew to be more than was left, which pays nothing. */
export const knownExtra = (payment: Payment) =>
  Math.max(0, countsFor(payment) - (payment.left?.amount ?? 0))

/** Whether a payment of whole months pays a due date, whose first due date then was `firstDue`. */
export const paysFor = (payment: Pick<Payment, 'due' | 'months'>, due: string, firstDue: string) =>
  payment.due >= firstDue && payment.due <= due && covers(payment, monthOf(due))

/** One due date that top-ups cleared, as a payment of it alone. `last` is the newest of them. */
export function clearing(
  { due, everyMonths, amount }: { due: string; everyMonths: number; amount: Money },
  last: Payment,
): Payment {
  const { id, ownerId, createdAt, updatedAt, deletedAt, billId, note } = last
  const from = { id, ownerId, createdAt, updatedAt, deletedAt, billId, note }
  // Paid late, so never dated before it was due, or saving would seem to start earlier.
  const date = last.date > due ? last.date : due
  return { ...from, date, due, months: everyMonths, amount, setsPrice: false }
}

/** What a payment towards what was missed stores, with what was left before it. */
export function topUpOf(
  {
    dues,
    owed,
  }: {
    readonly dues: readonly { readonly due: string; readonly everyMonths: number }[]
    readonly owed: Money
  },
  waived = 0,
): Pick<Payment, 'due' | 'months' | 'setsPrice' | 'missed' | 'left' | 'waived'> {
  const [oldest] = dues
  if (!oldest) throw new Error('Nothing is missed')
  return {
    due: oldest.due,
    months: oldest.everyMonths,
    setsPrice: false,
    missed: dues.map(({ due }) => due),
    left: owed,
    ...(waived > 0 && { waived: money(waived) }),
  }
}
