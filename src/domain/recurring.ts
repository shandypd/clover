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

/** The due date one period before a bill's first one. */
export const dueBefore = ({ firstDue, everyMonths }: Pick<Recurring, 'firstDue' | 'everyMonths'>) =>
  addMonths(firstDue, -everyMonths, Number(firstDue.slice(8)))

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

/**
 * How a bill saves for one due date: from the month it was last paid, or added, up to the month before
 * it is due. While an earlier due date is unpaid, or was paid late, from that one's month, as if it were
 * paid on time. Never earlier than as many months before as it comes every, so that paying ahead pauses
 * saving.
 */
export interface Saving {
  /** The first day of the first month to save in. */
  readonly from: string
  /** The last day of the last month to save in. */
  readonly until: string
  /** What a month asks: this one while saving, or the first when saving starts later. */
  readonly share: Money
  /** What it adds to this month: its share while saving, and nothing once due or missed. */
  readonly monthly: Money
  /** What should be saved for it by the end of this month. All of it once due or missed. */
  readonly shouldHave: Money
}

/** One due date that needs money: missed, due this month, or the next one to save for. */
export interface Due {
  readonly bill: Recurring
  readonly due: string
  readonly price: Money
  /** How often it comes, as of this due date. */
  readonly everyMonths: number
  /** Before today and not paid. */
  readonly overdue: boolean
  readonly saving: Saving
}

export interface SetAside {
  /** Every unpaid due date, soonest first. */
  readonly dues: readonly Due[]
  /** What to set aside this month: the share of each due date being saved for. */
  readonly monthly: Money
  /** What should be saved by the end of this month, missed and due ones in full. */
  readonly shouldHave: Money
  /** The last day of this month. */
  readonly monthEnd: string
}

/**
 * What each month of a saving window asks. Each asks what is left of the price over the months left,
 * rounded up, so that the last ones take a little less and they add up to the price. Months that are
 * over keep what they asked at the price of their own time. From this month on, the price is that of
 * the due date, so that a change is still covered by then.
 */
function asksOf(
  bill: Recurring,
  payments: readonly Payment[],
  due: Terms & { readonly date: string },
  window: { readonly from: number; readonly until: number },
  thisMonth: number,
): number[] {
  const asks: number[] = []
  let asked = 0
  for (let month = window.from; month <= window.until; month++) {
    const terms =
      month < thisMonth ? termsAt(bill, payments, periodRange(monthAt(month)).last) : due
    // A price of another period, as after a bill went from yearly to monthly, for the same period.
    const price = costOf(terms, due.everyMonths).amount
    const ask = Math.max(0, Math.ceil((price - asked) / (window.until - month + 1)))
    asks.push(ask)
    asked += ask
  }
  return asks
}

/** `start` is the month saving may start in, from `savesFrom`, or that of the due before. */
function savingFor(
  bill: Recurring,
  payments: readonly Payment[],
  due: string,
  start: number,
  today: string,
): Saving {
  const terms = termsAt(bill, payments, due)
  const from = Math.max(start, monthOf(due) - terms.everyMonths)
  const until = Math.max(from, monthOf(due) - 1)
  const month = monthOf(today)
  const asks = asksOf(bill, payments, { ...terms, date: due }, { from, until }, month)
  const window = { from: periodRange(monthAt(from)).first, until: periodRange(monthAt(until)).last }
  // Due this month or missed: needed in full now, and nothing more is set aside for it.
  if (monthOf(due) <= month || due < today) {
    const share = money(asks.at(-1) ?? 0)
    return { ...window, share, monthly: money(0), shouldHave: terms.amount }
  }
  const saving = from <= month
  const share = money(asks[saving ? month - from : 0] ?? 0)
  const asked = sumOf(asks.slice(0, Math.max(0, month - from + 1)), (ask) => ask)
  return {
    ...window,
    share,
    monthly: saving ? share : money(0),
    // A price lowered since may need less than the months before it asked.
    shouldHave: money(Math.min(terms.amount.amount, asked)),
  }
}

/**
 * The month saving for the next due date may start in: that of the last payment. When it was made
 * late, the month it was due, since saving for the next one began then, and paying never changes the
 * figures. Two late payments count from their own month, as nothing was asked for the next one yet:
 * one from before the bill's first due date, as when adding a bill, and one for several periods.
 */
function savesFrom(bill: Recurring, payments: readonly Payment[]): number {
  const last = lastPayment(bill, payments)
  if (!last) return monthOf(bill.startDate)
  const wasSaving =
    last.due >= bill.firstDue && last.months <= termsAt(bill, payments, last.due).everyMonths
  return wasSaving ? Math.min(monthOf(last.date), monthOf(last.due)) : monthOf(last.date)
}

/** What to set aside this month, and each unpaid due date up to the first one after this month. */
export function setAside(records: RecordSet, today: string): SetAside {
  const { last } = periodRange(periodOf(today))
  const dues: Due[] = []
  for (const bill of records.recurring) {
    if (bill.deletedAt !== null) continue
    const payments = paymentsOf(bill, records.payments)
    let due = unpaidFrom(bill, payments, bill.firstDue)
    let start = savesFrom(bill, payments)
    while (bill.endDate === null || due <= bill.endDate) {
      const saving = savingFor(bill, payments, due, start, today)
      const { amount: price, everyMonths } = termsAt(bill, payments, due)
      dues.push({ bill, due, price, everyMonths, overdue: due < today, saving })
      if (due > last) break
      // The next one saves as if this one were paid on time, so that paying it changes nothing.
      start = monthOf(due)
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
    monthly: money(sumOf(dues, ({ saving }) => saving.monthly.amount)),
    shouldHave: money(sumOf(dues, ({ saving }) => saving.shouldHave.amount)),
    monthEnd: last,
  }
}

/** What one bill adds to this month's set-aside. */
export interface Asking {
  readonly bill: Recurring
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
