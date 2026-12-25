import { bufferOf, withBuffer } from './buffer.ts'
import { money, type Money } from './money.ts'
import {
  isoDay,
  monthAt,
  monthOf,
  monthRange,
  periodOf,
  periodRange,
  type MonthPeriod,
} from './period.ts'
import type { Payment, RecordSet, Recurring } from './records.ts'
import { newestFirst } from './order.ts'
import { covers } from './rules.ts'
import { clearing, countsFor, isTopUp, knownExtra, paysFor } from './topUps.ts'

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

/** The day of the month a bill is due on. Months that are too short have it on their last day. */
const dayOf = ({ firstDue, dayOfMonth }: Pick<Recurring, 'firstDue' | 'dayOfMonth'>) =>
  dayOfMonth ?? Number(firstDue.slice(8))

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

/** The month a price was made known in, which is the first to save for it. */
const knownIn = ({ from, knownFrom = from }: PriceChange) => monthOf(knownFrom)

/**
 * Every change of price, by date: those made on the bill, and those set by a payment of it. These
 * are read from the payment each time, so that they follow when it is corrected, deleted or
 * imported. The one made last replaces all others from its date on. With `month`, only those known
 * by then, so as they were in that month.
 */
function changesOf(
  bill: Recurring,
  payments: readonly Payment[],
  month = Infinity,
): readonly PriceChange[] {
  const paid = payments.flatMap((payment): PriceChange[] => {
    const { amount, billId, date, due, months, setsPrice, createdAt, deletedAt } = payment
    if (deletedAt !== null || billId !== bill.id || !setsPrice) return []
    const after = addMonths(due, months, dayOf(bill))
    // The next due date may have been moved to an earlier day since.
    const from = due < bill.firstDue && bill.firstDue < after ? bill.firstDue : after
    // Recorded later than it was made, the months between still asked for the price before.
    const recorded = isoDay(new Date(createdAt))
    const knownFrom = recorded > date ? recorded : date
    return [{ from, knownFrom, ...termsSetBy(amount, payment), setAt: createdAt }]
  })
  return [...bill.changes, ...paid]
    .filter((change) => knownIn(change) <= month)
    .sort((a, b) => a.setAt - b.setAt || a.from.localeCompare(b.from))
    .reduce<PriceChange[]>(
      (earlier, change) => [...earlier.filter(({ from }) => from < change.from), change],
      [],
    )
}

/** The price and how often for a due date. With `month`, as they were known in that month. */
export const termsAt = (
  bill: Recurring,
  payments: readonly Payment[],
  due: string,
  month?: number,
): Terms => termsOf(changesOf(bill, payments, month).findLast(({ from }) => from <= due) ?? bill)

/** The cost of one month, rounded up so that the months always cover the whole. */
export const perMonth = ({ amount, everyMonths }: Terms): Money =>
  money(Math.ceil(amount.amount / everyMonths), amount.currency)

const sumOf = <T>(list: readonly T[], amount: (one: T) => number) =>
  list.reduce((sum, one) => sum + amount(one), 0)

const livePayments = (payments: readonly Payment[]) =>
  payments.filter(({ deletedAt }) => deletedAt === null)

type Kept = NonNullable<Recurring['missed']>[number]

/** What one from before the first due date moved costs. */
const keptTerms = (bill: Recurring, payments: readonly Payment[], kept: Kept): Terms => ({
  amount: kept.amount ?? termsAt(bill, payments, kept.due).amount,
  everyMonths: kept.everyMonths,
})

export interface Settled {
  /** The payments that cover whole due dates, by due date, with one for each that top-ups cleared. */
  readonly covering: readonly Payment[]
  /** What was paid of the oldest one that is not cleared yet. */
  readonly partly: { readonly due: string; readonly paid: number } | null
  /** What two devices together paid too much, as when each paid all that was missed. */
  readonly over: number
}

/**
 * The payments of a bill, with its top-ups taken off what was missed, the oldest first. They count
 * together, at the prices of now, so it does not matter which came first.
 */
export function settledOf(bill: Recurring, payments: readonly Payment[]): Settled {
  const ofBill = livePayments(payments).filter(({ billId }) => billId === bill.id)
  let covering = sortedByDue(ofBill.filter((payment) => !isTopUp(payment)))
  const topUps = ofBill.filter(isTopUp).sort(newestFirst)
  const [last] = topUps
  if (!last) return { covering, partly: null, over: 0 }
  // Those that can only pay the oldest ones go first.
  const rests = topUps
    .map((topUp) => ({ until: topUp.missed?.at(-1) ?? topUp.due, rest: countsFor(topUp) }))
    .sort((a, b) => a.until.localeCompare(b.until))
  for (;;) {
    const due = oldestUnpaid(bill, covering)
    const able = rests.filter(({ until, rest }) => until >= due && rest > 0)
    const isOver = bill.endDate !== null && due > bill.endDate
    if (able.length === 0 || isOver) break
    const kept = bill.missed?.find((one) => one.due === due)
    const terms = kept ? keptTerms(bill, payments, kept) : termsAt(bill, payments, due)
    const paid = sumOf(able, ({ rest }) => rest)
    let asks = terms.amount.amount
    if (paid < asks) return { covering, partly: { due, paid }, over: 0 }
    for (const one of able) {
      const takes = Math.min(one.rest, asks)
      one.rest -= takes
      asks -= takes
    }
    covering = sortedByDue([...covering, clearing({ due, ...terms }, last)])
  }
  const over = sumOf(rests, ({ rest }) => rest) - sumOf(topUps, knownExtra)
  return { covering, partly: null, over: Math.max(0, over) }
}

const sortedByDue = (payments: readonly Payment[]) =>
  [...payments].sort((a, b) => a.due.localeCompare(b.due) || a.months - b.months)

const paymentsOf = (bill: Recurring, payments: readonly Payment[]) =>
  settledOf(bill, payments).covering

/**
 * The due dates from before the first one moved that are not paid. A payment for one of them that a
 * top-up cleared is for that one alone, also when the bill came less often then.
 */
const missedBefore = ({ missed = [] }: Recurring, covering: readonly Payment[]) =>
  missed.filter(({ due, firstDue }) => !covering.some((paid) => paysFor(paid, due, firstDue)))

/** The oldest due date that `covering` leaves unpaid. */
const oldestUnpaid = (bill: Recurring, covering: readonly Payment[]) =>
  missedBefore(bill, covering)[0]?.due ?? unpaidFrom(bill, covering, bill.firstDue)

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
    due = addMonths(due, months, dayOf(bill))
  }
  return due
}

/** The due date one period before a bill's first one. */
export const dueBefore = ({ firstDue, everyMonths }: Pick<Recurring, 'firstDue' | 'everyMonths'>) =>
  addMonths(firstDue, -everyMonths, Number(firstDue.slice(8)))

/** The oldest due date not paid yet. Worked out, so that deleting a payment makes it due again. */
export const nextDue = (bill: Recurring, payments: readonly Payment[]): string =>
  oldestUnpaid(bill, paymentsOf(bill, payments))

/** The due date after one that is unpaid, skipping those already paid. */
const dueAfter = (bill: Recurring, payments: readonly Payment[], due: string): string =>
  unpaidFrom(bill, payments, addMonths(due, termsAt(bill, payments, due).everyMonths, dayOf(bill)))

/** The first due date from today on that is unpaid, also when it is after the bill has ended. */
export function nextComing(bill: Recurring, payments: readonly Payment[], today: string): string {
  const covering = paymentsOf(bill, payments)
  // One paid ahead before what is coming moved is due again once that payment goes.
  const kept = missedBefore(bill, covering).find((one) => one.due >= today)
  if (kept) return kept.due
  let due = unpaidFrom(bill, covering, bill.firstDue)
  while (due < today) due = dueAfter(bill, covering, due)
  return due
}

/** The due dates that some months cover from one on, each with its price and how often it comes. */
export function duesCovered(
  bill: Recurring,
  payments: readonly Payment[],
  { due: first, months }: Pick<Payment, 'due' | 'months'>,
): { readonly due: string; readonly terms: Terms }[] {
  const covered = []
  const end = monthOf(first) + months
  let due = first
  while (monthOf(due) < end) {
    const terms = termsAt(bill, payments, due)
    covered.push({ due, terms })
    due = addMonths(due, terms.everyMonths, dayOf(bill))
  }
  return covered
}

/** The usual price of what some months from a due date on cover, each due date at its own. */
export function usualCost(
  { bill, due }: { readonly bill: Recurring; readonly due: string },
  payments: readonly Payment[],
  months: number,
): Money {
  const end = monthOf(due) + months
  return money(
    sumOf(
      duesCovered(bill, payments, { due, months }),
      // The last one may be covered in part, as when 12 months are paid of one every 5 months.
      (one) => costOf(one.terms, Math.min(one.terms.everyMonths, end - monthOf(one.due))).amount,
    ),
  )
}

const sameTerms = (a: Terms, b: Terms) =>
  a.amount.amount === b.amount.amount && a.everyMonths === b.everyMonths

/** How the terms of a bill change: from now on, or also for the months they already counted in. */
type How = 'new' | 'fix'

/** Later than every price so far, so that it replaces them, even those a clock that ran ahead made. */
const nextPriceTime = (changes: readonly PriceChange[]) =>
  Math.max(Date.now(), ...changes.map(({ setAt }) => setAt + 1))

/**
 * The first month that counts a new price for a due date: this one, or the one that saving starts in
 * when that is later. A missed payment costs the new price too, so then it is the month of that one.
 */
export const countsFrom = (due: string, everyMonths: number, today: string): MonthPeriod =>
  monthAt(Math.min(monthOf(due), Math.max(monthOf(today), monthOf(due) - everyMonths)))

/**
 * The day from which due dates have a new price: the first of this month, or of the month after those
 * already paid, and never after the due date it is for. Saving counts it from this month on.
 */
function newPriceFrom(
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
 * Sets what a bill costs for a due date and those after it. A new price leaves what the months before
 * this one asked alone, so a price they counted stays stored, even when it is for the same due dates.
 * Fixing a mistake corrects the price in use, also for the months it already counted in.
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
  const known = how === 'fix' && current ? knownIn(current) : monthOf(today)
  const before = {
    ...bill,
    changes: bill.changes.filter((change) => change.from < from || knownIn(change) < known),
  }
  // Back to the price before, there is nothing to change.
  const last = changesOf(before, payments).at(-1)
  if (sameTerms(last ?? bill, terms) && (!last || last.from <= due)) return before
  const change = {
    from,
    ...(known !== monthOf(from) && { knownFrom: periodRange(monthAt(known)).first }),
    ...termsOf(terms),
    setAt: nextPriceTime(changes),
  }
  return { ...bill, changes: [...before.changes, change] }
}

/**
 * The stored prices once the next due date moves from `due` to `next`. The one in use moves along to
 * an earlier day. Those for later due dates stay for them, and count for `next` once it is that late.
 */
function movedPrices({ changes }: Recurring, due: string, next: string, everyMonths: number) {
  // The due dates after it move by as many months, less the whole periods that are skipped.
  const moved = (monthOf(next) - monthOf(due)) % everyMonths
  return changes.map((change): PriceChange => {
    const { from, knownFrom = from } = change
    if (from <= due) return next < from ? { ...change, from: next, knownFrom } : change
    // From the first of the month, as its due date may now be on an earlier day.
    const { first } = periodRange(monthAt(monthOf(from) + moved))
    return { ...change, from: first, knownFrom }
  })
}

/** A bill whose first due date was chosen, so its day of the month is the one it is due on. */
function onNewDay(bill: Recurring): Recurring {
  const moved = { ...bill }
  delete moved.dayOfMonth
  return moved
}

/**
 * An edit of what is due next: its date, which moves from `due` to `next`, and its terms. A fix
 * corrects the price in use first, so that moving the date as well leaves older prices alone. With
 * the same terms only the date moves, and prices already set for later due dates stay.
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
  const samePrice = sameTerms(termsAt(bill, payments, due), terms)
  if (next === due && samePrice) return bill
  const priced =
    how === 'fix' && !samePrice ? withTerms(bill, payments, due, terms, 'fix', today) : bill
  const { everyMonths } = termsAt(priced, payments, due)
  const moved =
    next === due
      ? priced
      : onNewDay({
          ...priced,
          firstDue: next,
          changes: movedPrices(priced, due, next, everyMonths),
        })
  return samePrice ? moved : withTerms(moved, payments, next, terms, 'new', today)
}

/**
 * The bill with what is coming apart from what was due before, so that editing one leaves the other.
 * What was paid of that stays too, since deleting the payment makes it due again. Nothing changes when
 * nothing was missed, unless the next due date or how often changes, or the bill starts again after it had ended.
 */
function withMissedApart(
  bill: Recurring,
  payments: readonly Payment[],
  today: string,
  { changesWhen, restarts }: { readonly changesWhen: boolean; readonly restarts: boolean },
): Recurring {
  const { firstDue, endDate } = bill
  const next = nextComing(bill, payments, today)
  const covering = paymentsOf(bill, payments)
  // The month it is due next may be too short for its day.
  const onDay = (day: number) => Number(next.slice(8)) < day && { dayOfMonth: day }
  const paidAhead = bill.missed?.find((one) => one.due === next)
  if (paidAhead) {
    // With only another price, the date it moved to stays.
    if (!changesWhen && !restarts) return bill
    // It is what is coming again, on the day of the month it had then.
    const days = (bill.missed ?? [])
      .filter((one) => one.firstDue === paidAhead.firstDue)
      .map((one) => Number(one.due.slice(8)))
    const missed = bill.missed?.filter((one) => one.due < next)
    return { ...onNewDay(bill), firstDue: next, ...onDay(Math.max(...days)), missed }
  }
  // After its end nothing was due.
  const wasDue = (due: string) => endDate === null || due <= endDate
  const before: Kept[] = []
  let due = firstDue
  while (due < next && wasDue(due)) {
    const { everyMonths } = termsAt(bill, payments, due)
    before.push({ due, firstDue, everyMonths })
    // A payment for fewer months than usual makes the next one due sooner.
    const paidUntil = covering
      .filter((paid) => paysFor(paid, due, firstDue))
      .map((paid) => monthOf(paid.due) + paid.months - monthOf(due))
    due = addMonths(
      due,
      paidUntil.length > 0 ? Math.min(everyMonths, Math.max(...paidUntil)) : everyMonths,
      dayOf(bill),
    )
  }
  const topUps = new Set(payments.filter(isTopUp).map(({ id }) => id))
  const toppedUp = covering.some((paid) => topUps.has(paid.id) && paid.due >= firstDue)
  const isUnpaid = (one: Kept) => !covering.some((paid) => paysFor(paid, one.due, firstDue))
  const movesPaid = changesWhen && before.length > 0
  if (!toppedUp && !before.some(isUnpaid) && !movesPaid && !restarts) return bill
  const missed = [...(bill.missed ?? []).filter((one) => wasDue(one.due)), ...before]
  return {
    ...bill,
    firstDue: next,
    ...onDay(dayOf(bill)),
    ...(bill.missed || missed.length > 0 ? { missed } : {}),
  }
}

/**
 * The edited bill, with what was due before at the right price. What is still missed costs a new price
 * too, unless it came more or less often, as the price is then for another time. The rest keeps the
 * price it had `before` the edit.
 */
function withMissedPrices(
  edited: Recurring,
  before: Recurring,
  payments: readonly Payment[],
  terms: Terms | null,
): Recurring {
  if (!before.missed) return edited
  const covering = paymentsOf(before, payments)
  const missed = before.missed.map((kept): Kept => {
    const { amount } = keptTerms(before, payments, kept)
    const unpaid = !covering.some((paid) => paysFor(paid, kept.due, kept.firstDue))
    if (terms) {
      const repriced = unpaid && kept.everyMonths === terms.everyMonths
      return { ...kept, amount: repriced ? terms.amount : amount }
    }
    const same = keptTerms(edited, payments, kept).amount.amount === amount.amount
    return same ? kept : { ...kept, amount }
  })
  return { ...edited, missed }
}

/** What the months before this one asked for a due date. One after the end asked nothing since that was set. */
function askedSoFar(bill: Recurring, payments: readonly Payment[], due: string, today: string) {
  const month = periodRange(periodOf(today)).first
  // Without a buffer, as that counts as if it had always been as it is now.
  const plain = { recurring: [{ ...bill, buffer: 0 }], payments: [...payments], settings: [] }
  const saving = setAside(plain, today).dues.find((one) => one.due === due)?.saving
  const kept = bill.askedBefore?.due === due ? bill.askedBefore.amount : money(0)
  return { due, month, amount: saving?.askedBefore ?? kept }
}

/** The bill with another end. One that stops saving for what is coming keeps what was asked for it. */
export function withEnd(
  bill: Recurring,
  payments: readonly Payment[],
  endDate: string | null,
  today: string,
): Recurring {
  const due = nextComing(bill, payments, today)
  const isOver = (end: string | null) => end !== null && due > end
  const ended = { ...bill, endDate }
  if (!isOver(endDate) || isOver(bill.endDate)) return ended
  return { ...ended, askedBefore: askedSoFar(bill, payments, due, today) }
}

/**
 * An edit of what is coming: its next due date, its price and how often it comes. What was missed was
 * due already, so it keeps its dates. With `restarts`, the bill had ended, and goes on from `next` with
 * nothing due in between.
 */
export function withComing(
  bill: Recurring,
  payments: readonly Payment[],
  next: string,
  terms: Terms,
  how: How,
  today: string,
  restarts = false,
): Recurring {
  const due = nextComing(bill, payments, today)
  const same = sameTerms(termsAt(bill, payments, due), terms)
  if (next === due && same && !restarts) return bill
  const changesWhen = next !== due || terms.everyMonths !== termsAt(bill, payments, due).everyMonths
  const apart = withMissedApart(bill, payments, today, { changesWhen, restarts })
  const edited = withNext(apart, payments, due, next, terms, how, today)
  const priced = withMissedPrices(edited, apart, payments, same ? null : terms)
  const keepsAsked = how === 'new' || same || restarts || bill.askedBefore !== undefined
  if (!restarts && !(changesWhen && keepsAsked)) return priced
  return { ...priced, askedBefore: { ...askedSoFar(bill, payments, due, today), due: next } }
}

/**
 * What the form of a saved payment fills in for other months: their usual price, or the payment's own
 * when that sets the price. The saved amount for the months it had.
 */
export function amountFor(payment: Payment, months: number, records: RecordSet): Money {
  const { amount } = payment
  if (months === payment.months) return amount
  const bill = records.recurring.find(({ id }) => id === payment.billId)
  if (payment.setsPrice || !bill) return costOf(termsSetBy(amount, payment), months)
  return usualCost({ bill, due: payment.due }, records.payments, months)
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
  /** What should be saved for it by the end of this month, with its buffer. All of it once due or missed. */
  readonly shouldHave: Money
  /** What the months before this one asked for it. */
  readonly askedBefore: Money
}

/** One due date that needs money: missed, due this month, or the next one to save for. */
export interface Due {
  readonly bill: Recurring
  readonly due: string
  readonly price: Money
  /** What is still to pay of the price. Less than that once part of a missed one was paid. */
  readonly left: Money
  /** How often it comes, as of this due date. */
  readonly everyMonths: number
  /** The percentage saved on top of the price, or 0. */
  readonly buffer: number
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
}

/**
 * What each month asks for a due date, from the one saving may `start` in to the last before it is due,
 * once the months `before` that asked some of it.
 * Each asks what is left of the price over the months left, rounded up, so that the last ones take a
 * little less and they add up to the price. Months that are over keep what they asked: for the price, and how
 * often, as they were known then. From this month on they ask for what is left of its price
 * now, so that a change is still covered by then. The buffer has no history: it counts in every month as
 * it is now.
 */
function asksOf(
  bill: Recurring,
  payments: readonly Payment[],
  due: Terms & { readonly date: string },
  {
    start,
    until,
    before,
  }: { readonly start: number; readonly until: number; readonly before: number },
  buffer: number,
  thisMonth: number,
): number[] {
  const asks: number[] = []
  let asked = before
  for (let month = start; month <= until; month++) {
    const isOver = month < thisMonth
    const terms = isOver ? termsAt(bill, payments, due.date, month) : due
    const dueMonth = monthOf(due.date)
    const from = Math.max(start, dueMonth - terms.everyMonths)
    const last = Math.max(from, dueMonth - 1)
    const { amount: whole } = withBuffer(terms.amount, buffer)
    const saves = from <= month && month <= last
    const ask = saves ? Math.max(0, Math.ceil((whole - asked) / (last - month + 1))) : 0
    asks.push(ask)
    asked += ask
  }
  return asks
}

/**
 * How to save for one due date, of which `left` is still to pay. `startsIn` is the month saving may start in, from
 * `savesFrom`, or that of the due before.
 */
function savingFor(
  bill: Recurring,
  payments: readonly Payment[],
  { due, left, ...terms }: Terms & { readonly due: string; readonly left: Money },
  startsIn: number,
  buffer: number,
  today: string,
): Saving {
  const kept = bill.askedBefore?.due === due ? bill.askedBefore : null
  const start = kept ? monthOf(kept.month) : startsIn
  const before = kept ? withBuffer(kept.amount, buffer).amount : 0
  const from = Math.max(start, monthOf(due) - terms.everyMonths)
  const until = Math.max(from, monthOf(due) - 1)
  const month = monthOf(today)
  const asks = asksOf(
    bill,
    payments,
    { ...terms, date: due },
    { start, until, before },
    buffer,
    month,
  )
  const whole = withBuffer(terms.amount, buffer)
  const over = sumOf(asks.slice(0, Math.max(0, month - start)), (ask) => ask)
  const askedBefore = money(before + over)
  const window = { from: periodRange(monthAt(from)).first, until: periodRange(monthAt(until)).last }
  // Due this month or missed: needed in full now, and nothing more is set aside for it. A buffer is for
  // what may still go up, and what was missed has happened.
  if (monthOf(due) <= month || due < today) {
    const share = money(asks.at(-1) ?? 0)
    return {
      ...window,
      share,
      monthly: money(0),
      shouldHave: due < today ? left : whole,
      askedBefore,
    }
  }
  const saving = from <= month
  const share = money(asks[(saving ? month : from) - start] ?? 0)
  const asked = before + sumOf(asks.slice(0, Math.max(0, month - start + 1)), (ask) => ask)
  return {
    ...window,
    share,
    askedBefore,
    monthly: saving ? share : money(0),
    // A price lowered since may need less than the months before it asked.
    shouldHave: money(Math.min(whole.amount, asked)),
  }
}

/**
 * The month saving for the next due date may start in: that of the last payment. When that caught up
 * on what was missed, the month of the last due date it covers, since saving for the next one began
 * then, and paying never changes the figures. One from before the bill's first due date, as when
 * adding a bill, counts from its own month, as nothing was asked for the next one yet.
 */
function savesFrom(bill: Recurring, payments: readonly Payment[]): number {
  const last = lastPayment(bill, payments)
  if (!last) return monthOf(bill.startDate)
  // Of those from before what is coming moved, only the ones that counted then.
  const before = bill.missed?.findLast(({ due, firstDue }) => paysFor(last, due, firstDue))
  if (before) return monthOf(before.due <= last.date ? before.due : last.date)
  const lastDue = duesCovered(bill, payments, last).at(-1)?.due ?? last.due
  const caughtUp = last.due >= bill.firstDue && lastDue <= last.date
  return monthOf(caughtUp ? lastDue : last.date)
}

/** What to set aside this month, and each unpaid due date up to the first one after this month. */
export function setAside(records: RecordSet, today: string): SetAside {
  const { last } = periodRange(periodOf(today))
  const dues: Due[] = []
  for (const bill of records.recurring) {
    if (bill.deletedAt !== null) continue
    const { covering: payments, partly } = settledOf(bill, records.payments)
    const buffer = bufferOf(bill, records.settings)
    const isOver = (due: string) => bill.endDate !== null && due > bill.endDate
    let start = savesFrom(bill, payments)
    const add = (one: Terms & { readonly due: string }) => {
      const { due, amount: price, everyMonths } = one
      const left = money(price.amount - (partly?.due === due ? partly.paid : 0))
      const saving = savingFor(bill, payments, { ...one, left }, start, buffer, today)
      dues.push({ bill, due, price, left, everyMonths, buffer, overdue: due < today, saving })
      // The next one saves as if this one were paid on time, so that paying it changes nothing.
      start = monthOf(due)
    }
    /** Whether the first one after this month is listed, which is the last to list. */
    const hasNext = () => {
      const newest = dues.at(-1)
      return newest?.bill === bill && newest.due > last
    }
    const lastPaid = payments.at(-1)?.due ?? ''
    for (const kept of missedBefore(bill, payments)) {
      if (isOver(kept.due) || hasNext()) break
      const began = start
      add({ due: kept.due, ...keptTerms(bill, records.payments, kept) })
      // Saving for the next one began at the last payment, when that is for a later one than this.
      if (lastPaid > kept.due) start = began
    }
    let due = unpaidFrom(bill, payments, bill.firstDue)
    while (!hasNext() && !isOver(due)) {
      add({ due, ...termsAt(bill, payments, due) })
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
