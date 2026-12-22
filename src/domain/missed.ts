import { money, type Money } from './money.ts'
import { monthOf } from './period.ts'
import type { Payment, Recurring } from './records.ts'
import { duesCovered, setAside, termsAt, usualCost, type Due } from './recurring.ts'

/** What was missed, so due before today and not paid, and catching up on it in one payment. */

/** A bill with missed payments. */
export interface Missed {
  readonly bill: Recurring
  /** Oldest first. */
  readonly dues: readonly Due[]
  /** Each at its own price. */
  readonly owed: Money
}

const sumOf = (amounts: readonly Money[]) =>
  money(amounts.reduce((sum, { amount }) => sum + amount, 0))

/** One for each bill that has any, in the order of `dues`, so the one that waits longest is first. */
export function missedOf(dues: readonly Due[]): Missed[] {
  const byBill = new Map<string, Due[]>()
  for (const due of dues.filter(({ overdue }) => overdue)) {
    byBill.set(due.bill.id, [...(byBill.get(due.bill.id) ?? []), due])
  }
  return [...byBill.values()].flatMap((ofBill) => {
    const [oldest] = ofBill
    if (!oldest) return []
    return [{ bill: oldest.bill, dues: ofBill, owed: sumOf(ofBill.map(({ price }) => price)) }]
  })
}

export const owedInAll = (missed: readonly Missed[]) => sumOf(missed.map(({ owed }) => owed))

/** What a new payment of a bill starts from. */
export interface ToPay {
  readonly bill: Recurring
  /** The oldest due date that is unpaid. */
  readonly due: string
  /** Months from `due` that cover the first missed payment, the first two, and so on. */
  readonly catchUp: readonly number[]
}

/** The most months that one payment may cover. */
const MOST_MONTHS = 120

/**
 * What to pay of a bill, from all that is unpaid of it. One payment covers months in one run, so it
 * catches up only until a due date that was already paid.
 */
export function toPay(ofBill: readonly Due[]): ToPay | null {
  const [oldest] = ofBill
  if (!oldest) return null
  const catchUp: number[] = []
  let months = 0
  for (const { due, everyMonths, overdue } of ofBill) {
    const follows = monthOf(due) === monthOf(oldest.due) + months
    months += everyMonths
    if (!overdue || !follows || months > MOST_MONTHS) break
    catchUp.push(months)
  }
  return { bill: oldest.bill, due: oldest.due, catchUp }
}

/**
 * The months that an amount pays for: as many missed payments as it comes to exactly, the oldest
 * first. Any other amount is for all that was missed, or for one period when nothing was.
 */
export function monthsPaidBy(
  pay: ToPay,
  payments: readonly Payment[],
  amount: Money | null,
): number {
  const exact = pay.catchUp.find(
    (months) => usualCost(pay, payments, months).amount === amount?.amount,
  )
  return exact ?? pay.catchUp.at(-1) ?? termsAt(pay.bill, payments, pay.due).everyMonths
}

/** Months from its due date that cover the first due date a payment covers, the first two, and so on. */
export function countsCovered(
  bill: Recurring,
  payments: readonly Payment[],
  payment: Pick<Payment, 'due' | 'months'>,
): number[] {
  return duesCovered(bill, payments, payment).map(({ due, terms }) =>
    // The last one may be covered in part.
    Math.min(monthOf(due) - monthOf(payment.due) + terms.everyMonths, payment.months),
  )
}

/**
 * What a saved payment can be corrected to: every number of due dates it covers, and those with the
 * missed ones that follow it, up to one already paid.
 */
export function countsToCorrect(
  bill: Recurring,
  payments: readonly Payment[],
  payment: Pick<Payment, 'due' | 'months'>,
  today: string,
): number[] {
  const counts = countsCovered(bill, payments, payment)
  let months = payment.months
  // Only the due dates count here, which no setting changes.
  const alone = { recurring: [bill], payments: [...payments], settings: [] }
  for (const one of setAside(alone, today).dues) {
    const follows = monthOf(one.due) === monthOf(payment.due) + months
    if (!one.overdue || !follows || months + one.everyMonths > MOST_MONTHS) continue
    months += one.everyMonths
    counts.push(months)
  }
  return counts
}

/**
 * The months to choose from: every number of due dates in `counts`, then the usual longer ones, or
 * all usual ones from `least` on.
 */
export function monthChoices(
  everyMonths: number,
  counts: readonly number[] = [],
  least = counts.at(-1) ?? everyMonths,
): number[] {
  const usual = [1, 2, 3, 6, 12, 24, 36, everyMonths, everyMonths * 2]
  return [...new Set([...counts, ...usual.filter((count) => count >= least)])]
    .filter((count) => count <= MOST_MONTHS)
    .sort((a, b) => a - b)
}
