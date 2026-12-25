import type { z } from 'zod'
import {
  asksIn,
  comingAt,
  costOf,
  dueAfter,
  filled,
  filledUntil,
  isAfterEnd,
  leftOf,
  missedDues,
  monthStart,
  paidOf,
  sumOf,
  type Books,
} from './dues.ts'
import { money, type Money } from './money.ts'
import { monthOf } from './period.ts'
import { dueId, type Bill, type billDraftSchema, type DueDate, type Payment } from './records.ts'
import { showDate } from './rules.ts'

/**
 * What each edit and payment changes. An edit of a bill only reaches what is coming, and what was due
 * before stays as it was. Each takes the books of one bill and gives them back changed, or throws to
 * refuse, in words for the user. The repository stores the difference.
 */

/** The fields every record has. */
export type Stored = Pick<Bill, 'id' | 'ownerId' | 'createdAt' | 'updatedAt' | 'deletedAt'>

/** With the next due date. */
export type BillDraft = Readonly<z.infer<typeof billDraftSchema>>

const dayOf = (day: string) => Number(day.slice(8))

/**
 * A new bill. One paid before starts with that payment, so that saving counts from then. Nothing was
 * asked for the first due date before this month, or the one it was last paid in. The one paid before
 * was never due here, so it costs nothing, and is not owed when that payment is deleted.
 */
export function newBill(
  stored: Stored,
  { due, ...draft }: BillDraft,
  lastPaid: { readonly stored: Stored; readonly date: string } | null,
  today: string,
): Books {
  const bill: Bill = { ...stored, ...draft, dayOfMonth: dayOf(due) }
  const { amount, everyMonths } = draft
  const dueDate = (number: number, day: string, from: string): DueDate => ({
    ...{ ...stored, id: dueId(bill.id, number), billId: bill.id, number, due: day },
    ...{ amount, everyMonths, savingFrom: monthStart(from), askedBefore: money(0) },
  })
  if (!lastPaid) return { bill, dues: [dueDate(0, due, today)], payments: [] }
  const { date } = lastPaid
  if (date >= due) {
    throw new Error(`Last paid must be before ${showDate(due)}, when it is due next`)
  }
  const before = { ...dueDate(0, date, date), amount: money(0) }
  const payment: Payment = {
    ...{ ...lastPaid.stored, date, amount, billId: bill.id, note: bill.name },
    ...{ paidTo: [{ dueId: before.id, amount: money(0) }], towardsMissed: false, replaced: null },
  }
  return { bill, dues: [before, dueDate(1, due, date)], payments: [payment] }
}

/** The unpaid due dates after one follow it again, as the bill is now. */
function followed(bill: Bill, dues: readonly DueDate[], payments: readonly Payment[], at: number) {
  const after = dues.slice(0, at + 1)
  for (const one of dues.slice(at + 1)) {
    const last = after.at(-1)
    if (!last || paidOf(payments, one.id) > 0) after.push(one)
    else after.push({ ...dueAfter(bill, last), createdAt: one.createdAt, updatedAt: one.updatedAt })
  }
  return after
}

/** Throws unless a new date for what is coming stays between the due dates before and after it. */
function refuseOutOfOrder({ bill, dues, payments }: Books, at: number, due: string) {
  const before = dues
    .slice(0, at)
    .findLast((one) => paidOf(payments, one.id) > 0 || !isAfterEnd(bill, one.due))
  if (before && due <= before.due) {
    const why = leftOf(before, payments) > 0 ? 'was missed' : 'is already paid'
    throw new Error(`Next due must be after ${showDate(before.due)}, which ${why}`)
  }
  const after = dues.slice(at + 1).find((one) => paidOf(payments, one.id) > 0)
  if (after && due >= after.due) {
    throw new Error(`Next due must be before ${showDate(after.due)}, which is already paid`)
  }
}

/**
 * An edited bill. A new price, date or how often is for what is coming, whose rest is spread over the
 * months left. The months before this one keep what they asked. While a bill is ended they ask nothing,
 * and once it goes on again, what would have been due in between never was.
 */
export function editBill(books: Books, { due, ...draft }: BillDraft, today: string): Books {
  const { payments } = books
  const at = comingAt(books, today)
  const coming = books.dues[at]
  if (!coming) throw new Error('The due dates of this bill are missing. Add it again.')
  const { amount, everyMonths, ...rest } = draft
  const moves = due !== coming.due
  const costsOther = amount.amount !== coming.amount.amount || everyMonths !== coming.everyMonths
  const wasOver = isAfterEnd(books.bill, coming.due)
  const isOver = isAfterEnd(draft, due)
  if (moves) refuseOutOfOrder(books, at, due)
  const bill: Bill = {
    ...{ ...books.bill, ...rest },
    ...(costsOther && { amount, everyMonths }),
    ...(moves && { dayOfMonth: dayOf(due) }),
  }
  if (!moves && !costsOther && wasOver === isOver) return { ...books, bill }
  const asked = asksIn(coming, coming.amount.amount, 0, monthOf(today)).asked
  const edited: DueDate = {
    ...{ ...coming, due, amount, everyMonths, savingFrom: monthStart(today) },
    askedBefore: wasOver ? coming.askedBefore : money(asked),
  }
  const dues = books.dues.map((one, index) => {
    if (index === at) return edited
    const skipped = wasOver && !isOver && index < at && isAfterEnd(books.bill, one.due)
    const paid = paidOf(payments, one.id)
    return skipped && paid < one.amount.amount ? { ...one, amount: money(paid) } : one
  })
  return { bill, dues: followed(bill, dues, payments, at), payments }
}

/** The most months that one payment may cover. */
const MOST_MONTHS = 120
const USUAL_MONTHS: readonly number[] = [1, 2, 3, 6, 12, 24, 36]

/** Whole due dates that one payment can be for. */
export interface Covering {
  readonly months: number
  /** What they cost as usual. */
  readonly usual: Money
  readonly dues: readonly DueDate[]
}

/**
 * What a payment of whole due dates can be for: the first one, the first two, and so on, up to one
 * already paid. Of the longer ones only the usual, such as a year. For a payment to correct, pass the
 * books without it, where its due dates start, and how many it has.
 */
export function coverings(books: Books, first: number, has = 1): Covering[] {
  const start = books.dues[first]
  if (!start) return []
  const upTo = monthOf(start.due) + MOST_MONTHS
  const { dues, payments } = filledUntil(books, ({ due }) => monthOf(due) >= upTo)
  const found: Covering[] = []
  let covered: Covering = { months: 0, usual: money(0), dues: [] }
  for (const one of dues.slice(first)) {
    const left = leftOf(one, payments)
    const months = covered.months + one.everyMonths
    if (left === 0 || (months > MOST_MONTHS && found.length >= has)) break
    const usual = money(covered.usual.amount + left)
    covered = { months, usual, dues: [...covered.dues, one] }
    const count = covered.dues.length
    if (count <= Math.max(2, has) || USUAL_MONTHS.includes(months)) found.push(covered)
  }
  return found
}

type PaidTo = Payment['paidTo']

const wholeOf = ({ dues, payments }: Books, covered: readonly DueDate[]): PaidTo =>
  covered.map((one) => {
    const now = dues.find(({ id }) => id === one.id) ?? one
    return { dueId: one.id, amount: money(leftOf(now, payments)) }
  })

/** An amount shared among due dates, oldest first. With `clears`, all of them are done with. */
function sharedAmong(
  payments: readonly Payment[],
  dues: readonly DueDate[],
  amount: number,
  clears: boolean,
): PaidTo {
  let rest = amount
  return dues.flatMap((one) => {
    const left = leftOf(one, payments)
    const part = clears ? left : Math.min(left, rest)
    rest = Math.max(0, rest - part)
    return part > 0 ? [{ dueId: one.id, amount: money(part) }] : []
  })
}

export interface NewPayment {
  readonly date: string
  readonly amount: Money
  /** Pays the next due date whole, or several, for this many months. Null for what was missed. */
  readonly months: number | null
  /** The next ones cost the same, and come as often as this pays for. */
  readonly setsPrice?: boolean
  /** Nothing is left of what was missed, whatever was paid. */
  readonly clears?: boolean
}

/** Only what was missed can be done with for nothing. */
function refuseNothing({ amount }: Money) {
  if (amount === 0) throw new Error('Enter an amount above 0')
}

/** A payment of what was missed, or else of what is due next. */
export function paid(books: Books, stored: Stored, draft: NewPayment, today: string): Books {
  const { bill } = books
  const { date, amount, months, setsPrice = false, clears = false } = draft
  const common = { ...stored, date, amount, billId: bill.id, note: bill.name }
  if (months === null) {
    const missed = missedDues(books, today)
    const paidTo = sharedAmong(books.payments, missed, amount.amount, clears)
    const payment = { ...common, paidTo, towardsMissed: true, replaced: null }
    return { ...books, payments: [...books.payments, payment] }
  }
  refuseNothing(amount)
  const covered = coverings(books, comingAt(books, today)).find((one) => one.months === months)
  if (!covered) throw new Error('This cannot be paid for that many months')
  const paidTo = wholeOf(books, covered.dues)
  const replaced = setsPrice ? { amount: bill.amount, everyMonths: bill.everyMonths } : null
  const payment = { ...common, paidTo, towardsMissed: false, replaced }
  const after = filled(
    {
      ...{ bill: setsPrice ? { ...bill, amount, everyMonths: months } : bill },
      dues: withAll(books.dues, covered.dues),
      payments: [...books.payments, payment],
    },
    today,
  )
  if (!setsPrice) return after
  // Paid ahead, saving for the next one like it still starts now.
  const last = after.dues.findIndex(({ id }) => id === covered.dues.at(-1)?.id)
  const dues = followed(after.bill, after.dues, after.payments, last)
  const next = dues[last + 1]
  if (next && next.savingFrom > monthStart(today)) {
    dues[last + 1] = { ...next, savingFrom: monthStart(today) }
  }
  return { ...after, dues }
}

/** The due dates, with those that were only worked out so far. */
const withAll = (dues: readonly DueDate[], more: readonly DueDate[]) => [
  ...dues,
  ...more.filter(({ number }) => number > (dues.at(-1)?.number ?? -1)),
]

const without = (books: Books, id: string): Books => ({
  ...books,
  payments: books.payments.filter((payment) => payment.id !== id),
})

/** Where the due dates of a payment start, and how many it has. */
const spanOf = ({ dues }: Books, { paidTo }: Payment) => ({
  first: dues.findIndex(({ id }) => id === paidTo[0]?.dueId),
  has: paidTo.length,
})

const monthsOf = ({ dues }: Books, { paidTo }: Payment) =>
  sumOf(paidTo, ({ dueId }) => dues.find(({ id }) => id === dueId)?.everyMonths ?? 0)

/** The price that a payment set, while it still counts: not once another was set since. */
function priceSetBy(books: Books, payment: Payment): Money | null {
  const { bill, payments } = books
  if (!payment.replaced) return null
  if (payments.some((one) => one.replaced && one.createdAt > payment.createdAt)) return null
  const price = costOf(
    { amount: payment.amount, everyMonths: monthsOf(books, payment) || bill.everyMonths },
    bill.everyMonths,
  )
  return price.amount === bill.amount.amount ? price : null
}

/**
 * Another price for all after a due date that took the one a payment set, also those missed since.
 * With another how often, they follow each other again from there. Otherwise they keep their dates.
 */
function repriced(
  books: Books,
  after: number,
  { amount, everyMonths }: Pick<Bill, 'amount' | 'everyMonths'>,
  today: string,
): Books {
  // What was paid for many months can round to nothing for one.
  if (amount.amount === 0) throw new Error('The price must be above 0')
  const { bill, payments } = books
  const now = { ...bill, amount, everyMonths }
  if (everyMonths !== bill.everyMonths) {
    const last = books.dues.findIndex(({ number }) => number === after)
    return filled({ bill: now, dues: followed(now, books.dues, payments, last), payments }, today)
  }
  const repricedAt = (at: number) =>
    books.dues.map((one, index) => {
      const tookIt = one.number > after && one.amount.amount === bill.amount.amount
      if (!tookIt || index === at || leftOf(one, payments) === 0) return one
      return { ...one, amount: money(Math.max(amount.amount, paidOf(payments, one.id))) }
    })
  const at = comingAt(books, today)
  const coming = books.dues[at]
  if (!coming || coming.number <= after) return { bill: now, dues: repricedAt(-1), payments }
  // What past months asked for the one that is coming stays.
  const { name, endDate, buffer } = bill
  const draft = { name, endDate, buffer, due: coming.due, amount, everyMonths }
  return editBill({ ...books, dues: repricedAt(at) }, draft, today)
}

/** A saved payment to correct: what it could be for, or what was missed without it. */
export interface Correctable {
  readonly coverings: readonly Covering[]
  /** What was missed, with its own due dates first. */
  readonly missed: readonly DueDate[]
  readonly owed: Money
  /** What is left of its own due dates, which is all that "Nothing left to pay" clears. */
  readonly itsOwn: Money
}

export function correctable(books: Books, payment: Payment, today: string): Correctable {
  const others = without(books, payment.id)
  const { first, has } = spanOf(books, payment)
  const own = new Set(payment.paidTo.map(({ dueId }) => dueId))
  const open = new Set(missedDues(others, today).map(({ id }) => id))
  const missed = others.dues.filter(({ id }) => own.has(id) || open.has(id))
  const newest = books.dues.findLast(({ id }) => own.has(id))?.number ?? -1
  const left = (dues: readonly DueDate[]) =>
    money(sumOf(dues, (one) => leftOf(one, others.payments)))
  return {
    coverings: payment.towardsMissed ? [] : coverings(others, first, has),
    ...{ missed, owed: left(missed) },
    itsOwn: left(missed.filter(({ number }) => number <= newest)),
  }
}

export interface Correction {
  readonly date: string
  readonly amount: Money
  readonly months?: number
  readonly clears?: boolean
}

/** What a payment put aside of what it was for, as that turned out not to be owed. */
export const clearedBy = ({ towardsMissed, amount, paidTo }: Payment) =>
  towardsMissed ? Math.max(0, sumOf(paidTo, (part) => part.amount.amount) - amount.amount) : 0

/**
 * With another date for the payment from before the bill was added, which was due the day it was paid.
 * Saving for the next one counts from it, unless that was edited since.
 */
function withLastPaid(dues: readonly DueDate[], { paidTo, date }: Payment, to: string) {
  const [start, next, ...rest] = dues
  const isIt = start && start.id === paidTo[0]?.dueId && start.amount.amount === 0
  if (!isIt || !next || date === to) return dues
  if (to >= next.due)
    throw new Error(`This must be before ${showDate(next.due)}, when it is due next`)
  const isUntouched = next.savingFrom === monthStart(start.due)
  const savingFrom = isUntouched ? monthStart(to) : next.savingFrom
  return [{ ...start, due: to }, { ...next, savingFrom }, ...rest]
}

/** A corrected payment. What it is for stays as it was, unless that is what was corrected. */
export function corrected(all: Books, id: string, draft: Correction, today: string): Books {
  const payment = all.payments.find((one) => one.id === id)
  if (!payment) throw new Error('This entry was deleted')
  const { date, amount, months, clears = false } = draft
  const books = { ...all, dues: withLastPaid(all.dues, payment, date) }
  const others = without(books, id)
  const replaced = (paidTo: PaidTo, dues = books.dues): Books => ({
    ...{ ...books, dues },
    payments: books.payments.map((one) => (one.id === id ? { ...one, date, amount, paidTo } : one)),
  })
  const sameAmount = amount.amount === payment.amount.amount
  if (payment.towardsMissed) {
    if (sameAmount && clears === clearedBy(payment) > 0) return replaced(payment.paidTo)
    const { missed } = correctable(books, payment, today)
    const own = new Set(payment.paidTo.map(({ dueId }) => dueId))
    const newest = missed.findLastIndex((one) => own.has(one.id))
    const among = clears ? missed.slice(0, newest + 1) : missed
    const paidTo = sharedAmong(others.payments, among, amount.amount, clears)
    // Another device can have paid all of it too. Then this one paid nothing of its own.
    const none = payment.paidTo.map((part) => ({ ...part, amount: money(0) }))
    return replaced(paidTo.length > 0 ? paidTo : none)
  }
  refuseNothing(amount)
  const had = monthsOf(books, payment)
  const price = priceSetBy(books, payment)
  let now = replaced(payment.paidTo)
  if (months !== undefined && months !== had) {
    const { first, has } = spanOf(books, payment)
    const covered = coverings(others, first, has).find((one) => one.months === months)
    if (!covered) throw new Error('Another payment is for some of those months already')
    now = replaced(wholeOf(others, covered.dues), withAll(books.dues, covered.dues))
  }
  const kept = now.payments.find((one) => one.id === id) as Payment
  const { everyMonths } = books.bill
  const next = costOf({ amount, everyMonths: monthsOf(now, kept) || everyMonths }, everyMonths)
  if (!price || next.amount === price.amount) return filled(now, today)
  const last = now.dues.find((one) => one.id === kept.paidTo.at(-1)?.dueId)
  return repriced(now, last?.number ?? -1, { amount: next, everyMonths }, today)
}

/** Without a payment, so that what it paid is owed again, at the price from before it. */
export function unpaid(books: Books, id: string, today: string): Books {
  const payment = books.payments.find((one) => one.id === id)
  if (!payment) return books
  const others = filled(without(books, id), today)
  const last = books.dues.find(({ id }) => id === payment.paidTo.at(-1)?.dueId)
  if (!payment.replaced || !priceSetBy(books, payment) || !last) return others
  return repriced(others, last.number, payment.replaced, today)
}

/** What was missed at another amount, such as with a penalty. The newest due date takes the change. */
export function withMissedLeft(books: Books, left: Money, today: string): Books {
  const { payments } = books
  const missed = missedDues(books, today)
  if (missed.length === 0) throw new Error('Nothing is missed any more')
  if (left.amount === 0) {
    throw new Error('To clear it, pay 0 and tick Nothing left to pay')
  }
  let more = left.amount - sumOf(missed, (one) => leftOf(one, payments))
  const changed = new Map<string, DueDate>()
  for (const one of missed.toReversed()) {
    const change = Math.max(more, -leftOf(one, payments))
    if (change !== 0) {
      changed.set(one.id, { ...one, amount: money(one.amount.amount + change) })
    }
    more -= change
  }
  return { ...books, dues: books.dues.map((one) => changed.get(one.id) ?? one) }
}
