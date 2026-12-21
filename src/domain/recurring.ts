import { money, type Money } from './money.ts'
import { monthAt, monthOf, monthRange, periodOf, periodRange } from './period.ts'
import type { Payment, RecordSet, Recurring } from './records.ts'
import { covers } from './rules.ts'

/**
 * Recurring payments: when each is due, what it costs, and what to set aside for them each month, so
 * that each one is saved by the end of the month before it is due. Where the money is kept is up to
 * the user, so nothing here asks for a balance.
 */

export type Terms = Pick<Recurring, 'amount' | 'everyMonths'>

/** The same day some months later, or the last of that month when it is shorter. */
function addMonths(day: string, months: number, dayOfMonth: number): string {
  const index = monthOf(day) + months
  const { last } = monthRange(Math.floor(index / 12), (index % 12) + 1)
  const wanted = `${last.slice(0, 8)}${String(dayOfMonth).padStart(2, '0')}`
  return wanted < last ? wanted : last
}

const termsOf = ({ amount, everyMonths }: Terms): Terms => ({ amount, everyMonths })

/** What some months cost at a price, to the nearest whole. */
export const costOf = ({ amount, everyMonths }: Terms, months: number): Money =>
  money(Math.round((amount.amount * months) / everyMonths), amount.currency)

/** What a payment says about the bill it pays. */
type Link = Pick<Payment, 'due' | 'months' | 'setsPrice' | 'everyMonths'>

/** The price that a payment is for, and how often the bill comes when the payment sets that. */
function termsSetBy(amount: Money, { months, everyMonths = months }: Link): Terms {
  return { amount: costOf({ amount, everyMonths: months }, everyMonths), everyMonths }
}

type PriceChange = Recurring['changes'][number]

/**
 * Every change of price, by date: those made on the bill, and those set by a payment of it. These
 * are read from the payment each time, so that they follow when it is corrected, deleted or
 * imported. The one made last replaces all others from its date on.
 */
function changesOf(bill: Recurring, payments: readonly Payment[]): readonly PriceChange[] {
  const paid = payments.flatMap((payment): PriceChange[] => {
    const { amount, billId, due, months, setsPrice, createdAt, deletedAt } = payment
    if (deletedAt !== null || billId !== bill.id || !setsPrice) return []
    const after = addMonths(due, months, Number(bill.firstDue.slice(8)))
    // The next due date may have been moved to an earlier day since.
    const from = due < bill.firstDue && bill.firstDue < after ? bill.firstDue : after
    return [{ from, ...termsSetBy(amount, payment), setAt: createdAt }]
  })
  if (paid.length === 0) return bill.changes
  return [...bill.changes, ...paid]
    .sort((a, b) => a.setAt - b.setAt || a.from.localeCompare(b.from))
    .reduce<PriceChange[]>(
      (earlier, change) => [...earlier.filter(({ from }) => from < change.from), change],
      [],
    )
}

/** The price and how often for a due date. */
export const termsAt = (bill: Recurring, payments: readonly Payment[], due: string): Terms =>
  termsOf(changesOf(bill, payments).findLast(({ from }) => from <= due) ?? bill)

/** The cost of one month, rounded up so that the months always cover the whole. */
export const perMonth = ({ amount, everyMonths }: Terms): Money =>
  money(Math.ceil(amount.amount / everyMonths), amount.currency)

const sumOf = <T>(list: readonly T[], amount: (one: T) => number) =>
  list.reduce((sum, one) => sum + amount(one), 0)

const livePayments = (payments: readonly Payment[]) =>
  payments.filter(({ deletedAt }) => deletedAt === null)

const paymentsOf = (bill: Recurring, payments: readonly Payment[]) =>
  livePayments(payments)
    .filter(({ billId }) => billId === bill.id)
    .sort((a, b) => a.due.localeCompare(b.due) || a.months - b.months)

/** The newest payment of something, by due date. */
export const lastPayment = (bill: Recurring, payments: readonly Payment[]) =>
  paymentsOf(bill, payments).at(-1)

export const lastPaidDue = (bill: Recurring, payments: readonly Payment[]) =>
  lastPayment(bill, payments)?.due

/** This due date, or the first one after it that no payment covers. */
function unpaidFrom(bill: Recurring, payments: readonly Payment[], from: string): string {
  let due = from
  for (const payment of payments) {
    // Those before the first due date were made before it was moved, and count no more.
    if (payment.due < bill.firstDue || !covers(payment, monthOf(due))) continue
    const months = monthOf(payment.due) + payment.months - monthOf(due)
    due = addMonths(due, months, Number(bill.firstDue.slice(8)))
  }
  return due
}

/** The oldest due date not paid yet. Worked out, so that deleting a payment makes it due again. */
export const nextDue = (bill: Recurring, payments: readonly Payment[]): string =>
  unpaidFrom(bill, paymentsOf(bill, payments), bill.firstDue)

/** The due date after one that is unpaid, skipping those already paid. */
const dueAfter = (bill: Recurring, payments: readonly Payment[], due: string): string =>
  unpaidFrom(
    bill,
    payments,
    addMonths(due, termsAt(bill, payments, due).everyMonths, Number(bill.firstDue.slice(8))),
  )

const sameTerms = (a: Terms, b: Terms) =>
  a.amount.amount === b.amount.amount && a.everyMonths === b.everyMonths

/** How the terms of a bill change: from now on, or also for the months they already counted in. */
type How = 'new' | 'fix'

/** Later than every price so far, so that it replaces them, even those a clock that ran ahead made. */
const nextPriceTime = (changes: readonly PriceChange[]) =>
  Math.max(Date.now(), ...changes.map(({ setAt }) => setAt + 1))

/**
 * The day a new price for a due date starts. Unpaid months before that date already count a part of
 * it, so it starts in the first of those that is not over. Months up to the end of the last payment
 * count what was paid, or the price then.
 */
export function newPriceFrom(
  bill: Recurring,
  payments: readonly Payment[],
  due: string,
  today: string,
): string {
  const paidUntil = paymentsOf(bill, payments)
    .filter((payment) => payment.due < due)
    .map((payment) => monthOf(payment.due) + payment.months)
  const month = Math.max(monthOf(today), ...paidUntil)
  return month < monthOf(due) ? periodRange(monthAt(month)).first : due
}

/**
 * Sets what a bill costs for a due date and those after it. A new price leaves the months before it
 * starts alone. Fixing a mistake corrects the price in use, also for the months it already counted in.
 */
export function withTerms(
  bill: Recurring,
  payments: readonly Payment[],
  due: string,
  terms: Terms,
  how: How,
  today: string,
): Recurring {
  const changes = changesOf(bill, payments)
  const current = changes.findLast(({ from }) => from <= due)
  if (how === 'fix' && !current) {
    // A payment for later may still set another price, which this one replaces too.
    const fixed = { ...bill, ...termsOf(terms), changes: [] }
    return withTerms(fixed, payments, due, terms, 'new', today)
  }
  const from = how === 'fix' && current ? current.from : newPriceFrom(bill, payments, due, today)
  const before = { ...bill, changes: bill.changes.filter((change) => change.from < from) }
  // Back to the price before, there is nothing to change.
  const last = changesOf(before, payments).at(-1)
  if (sameTerms(last ?? bill, terms) && (!last || last.from <= due)) return before
  const change = { from, ...termsOf(terms), setAt: nextPriceTime(changes) }
  return { ...bill, changes: [...before.changes, change] }
}

/**
 * An edit of what is due next: its date, which moves from `due` to `next`, and its terms. A fix
 * corrects the price in use first, so that moving the date as well leaves older prices alone.
 */
export function withNext(
  bill: Recurring,
  payments: readonly Payment[],
  due: string,
  next: string,
  terms: Terms,
  how: How,
  today: string,
): Recurring {
  if (next === due && sameTerms(termsAt(bill, payments, due), terms)) return bill
  const priced = how === 'fix' ? withTerms(bill, payments, due, terms, 'fix', today) : bill
  const moved = next === due ? priced : { ...priced, firstDue: next }
  return withTerms(moved, payments, next, terms, 'new', today)
}

/**
 * What the form of a saved payment fills in for other months: their usual price, or the payment's own
 * when that sets the price. The saved amount for the months it had.
 */
export function amountFor(payment: Payment, months: number, records: RecordSet): Money {
  const { amount } = payment
  if (months === payment.months) return amount
  const bill = records.recurring.find(({ id }) => id === payment.billId)
  const terms =
    payment.setsPrice || !bill
      ? termsSetBy(amount, payment)
      : termsAt(bill, records.payments, payment.due)
  return costOf(terms, months)
}

/** Corrects the months a payment covers. How often the bill comes stays as it was. */
export function withMonths(link: Link, months: number): Link {
  const { due, setsPrice, everyMonths } = link
  if (months === link.months) return link
  if (!setsPrice) return { due, setsPrice, months, ...(everyMonths && { everyMonths }) }
  return { due, setsPrice, months, everyMonths: everyMonths ?? link.months }
}

/** One due date that needs money: overdue, due this month, or the next one to save for. */
export interface Due {
  readonly bill: Recurring
  readonly due: string
  readonly price: Money
  /** What it costs a month. */
  readonly monthly: Money
  /** Before today and not paid. */
  readonly overdue: boolean
  /** Whether it is so far off that saving has not started yet. */
  readonly notYet: boolean
  /** Whether that is because it was paid ahead. */
  readonly paidAhead: boolean
  /** What should be saved for it by the start of this month. */
  readonly target: Money
  /** What it adds to this month's amount to set aside. Nothing once it is due, or before saving. */
  readonly usual: Money
}

export interface SetAside {
  /** Every unpaid due date, soonest first. */
  readonly dues: readonly Due[]
  /** What to set aside this month: the monthly share of each bill being saved for. */
  readonly usual: Money
  /** What should have been saved by the start of this month for all that is unpaid. */
  readonly target: Money
}

/**
 * What a due date asks of this month. Saving for it runs over the months before it, as many as the
 * bill comes every, so that it is ready by the end of the month before.
 */
function dueOf(bill: Recurring, payments: readonly Payment[], due: string, today: string): Due {
  const terms = termsAt(bill, payments, due)
  const price = terms.amount.amount
  const left = Math.max(0, monthOf(due) - monthOf(today))
  const saving = left > 0 && left <= terms.everyMonths
  const done = Math.max(0, terms.everyMonths - left)
  return {
    bill,
    due,
    price: money(price),
    monthly: perMonth(terms),
    overdue: due < today,
    notYet: left > 0 && !saving,
    paidAhead: left > 0 && !saving && payments.length > 0,
    target: money(Math.floor((price * done) / terms.everyMonths)),
    usual: money(saving ? perMonth(terms).amount : 0),
  }
}

/** What to set aside this month, and each unpaid due date up to the first one after this month. */
export function setAside(records: RecordSet, today: string): SetAside {
  const { last } = periodRange(periodOf(today))
  const dues: Due[] = []
  for (const bill of records.recurring) {
    if (bill.deletedAt !== null) continue
    const payments = paymentsOf(bill, records.payments)
    let due = unpaidFrom(bill, payments, bill.firstDue)
    while (bill.endDate === null || due <= bill.endDate) {
      dues.push(dueOf(bill, payments, due, today))
      if (due > last) break
      due = dueAfter(bill, payments, due)
    }
  }
  // By id last, so that two devices list two alike the same way.
  dues.sort(
    (a, b) =>
      a.due.localeCompare(b.due) ||
      a.bill.name.localeCompare(b.bill.name) ||
      a.bill.id.localeCompare(b.bill.id),
  )
  return {
    dues,
    usual: money(sumOf(dues, ({ usual }) => usual.amount)),
    target: money(sumOf(dues, ({ target }) => target.amount)),
  }
}
