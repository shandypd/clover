import { formatDigits, money, type Money } from './money.ts'
import { monthOf } from './period.ts'
import type { Payment, RecordSet, Recurring } from './records.ts'
import { duesCovered, setAside, settledOf, type Due } from './recurring.ts'

/** What was missed, so due before today and not paid, and what is left of it. */

/** A bill with missed payments. */
export interface Missed {
  readonly bill: Recurring
  /** Oldest first. */
  readonly dues: readonly Due[]
  /** What is left to pay of them, each at its own price. */
  readonly owed: Money
  /** Part of the oldest one was paid. */
  readonly partly: boolean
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
    const partly = ofBill.some(({ price, left }) => left.amount < price.amount)
    return [
      { bill: oldest.bill, dues: ofBill, owed: sumOf(ofBill.map(({ left }) => left)), partly },
    ]
  })
}

export const owedInAll = (missed: readonly Missed[]) => sumOf(missed.map(({ owed }) => owed))

/** What a saved top-up can be corrected against. */
export interface Without {
  /** What is missed without it. */
  readonly missed: Missed
  /** What is left of the due dates it was for. "Nothing left to pay" never clears one missed since. */
  readonly itsOwn: Money
}

export function missedWithout(
  { payments, ...records }: RecordSet,
  { id, billId, missed: wasFor = [] }: Payment,
  today: string,
): Without | null {
  const others = payments.filter((payment) => payment.id !== id)
  const { dues } = setAside({ ...records, payments: others }, today)
  const missed = missedOf(dues).find(({ bill }) => bill.id === billId)
  if (!missed) return null
  const newest = wasFor.at(-1) ?? ''
  const own = missed.dues.filter(({ due }) => due <= newest)
  return { missed, itsOwn: sumOf(own.map(({ left }) => left)) }
}

/** Bills that top-ups paid too much of, in words, as two devices can each pay all of one. */
export const paidTooMuch = ({ recurring, payments }: RecordSet): string[] =>
  recurring
    .map(({ name, ...bill }) => ({
      name,
      over: settledOf({ name, ...bill }, payments).over,
    }))
    .filter(({ over }) => over > 0)
    .map(({ name, over }) => `${name}: ${formatDigits(money(over))} more paid than was missed`)

/** What a new payment of a bill starts from. */
export interface ToPay {
  readonly bill: Recurring
  /** The oldest due date that is unpaid. */
  readonly due: string
  /** What was missed, which is paid first. */
  readonly missed: Missed | null
}

/** The most months that one payment may cover. */
const MOST_MONTHS = 120

/** What to pay of a bill, from all that is unpaid of it. */
export function toPay(ofBill: readonly Due[]): ToPay | null {
  const [oldest] = ofBill
  if (!oldest) return null
  return { bill: oldest.bill, due: oldest.due, missed: missedOf(ofBill)[0] ?? null }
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
