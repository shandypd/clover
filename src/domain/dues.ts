import { bufferOf, withBuffer } from './buffer.ts'
import { money, type Money } from './money.ts'
import { monthAt, monthOf, monthRange, periodOf, periodRange } from './period.ts'
import { dueId, type Bill, type DueDate, type Payment, type RecordSet } from './records.ts'

/**
 * The due dates of bills: what is left of each, and what to set aside for them each month, so that
 * each one is saved by the end of the month before it is due. Everything here only reads. What an
 * edit or a payment changes is in changes.ts.
 */

/** One bill, with its due dates in order and its payments that are not deleted. */
export interface Books {
  readonly bill: Bill
  readonly dues: readonly DueDate[]
  readonly payments: readonly Payment[]
}

export const sumOf = <T>(list: readonly T[], amount: (one: T) => number) =>
  list.reduce((sum, one) => sum + amount(one), 0)

/** The first day of the month of a day. */
export const monthStart = (day: string) => periodRange(periodOf(day)).first

/** The same day some months later, or the last of that month when it is shorter. */
function addMonths(day: string, months: number, dayOfMonth: number): string {
  const { year, month } = monthAt(monthOf(day) + months)
  const { last } = monthRange(year, month)
  const wanted = `${last.slice(0, 8)}${String(dayOfMonth).padStart(2, '0')}`
  return wanted < last ? wanted : last
}

/** What some months cost at a price, to the nearest whole. */
export const costOf = (
  { amount, everyMonths }: Pick<Bill, 'amount' | 'everyMonths'>,
  months: number,
): Money => money(Math.round((amount.amount * months) / everyMonths), amount.currency)

/** What payments put towards a due date. */
export const paidOf = (payments: readonly Payment[], id: string) =>
  sumOf(payments, ({ paidTo }) =>
    sumOf(paidTo, (part) => (part.dueId === id ? part.amount.amount : 0)),
  )

/** What is still to pay of a due date. */
export const leftOf = ({ id, amount }: DueDate, payments: readonly Payment[]) =>
  Math.max(0, amount.amount - paidOf(payments, id))

/** Whether a day is after the end of a bill, so that nothing is due on it. */
export const isAfterEnd = ({ endDate }: Pick<Bill, 'endDate'>, day: string) =>
  endDate !== null && day > endDate

/**
 * The due date after another one, as the bill is now. Its edit time is the oldest there can be, so
 * that merging never takes one that was only worked out over one that was edited.
 */
export function dueAfter(bill: Bill, last: DueDate): DueDate {
  const { id: billId, ownerId, createdAt, amount, everyMonths, dayOfMonth } = bill
  // Or there would be no end to the ones after it, and the page would hang instead of saying so.
  if (!(bill.amount.amount > 0)) throw new Error('The price must be above 0')
  if (!(last.everyMonths > 0)) throw new Error(`${last.id} does not say how often it comes`)
  const number = last.number + 1
  return {
    ...{ id: dueId(billId, number), ownerId, createdAt, updatedAt: createdAt, deletedAt: null },
    ...{ billId, number, amount, everyMonths },
    due: addMonths(last.due, last.everyMonths, dayOfMonth),
    // Saving for it starts as if the one before were paid on time, so that paying changes nothing.
    savingFrom: monthStart(last.due),
    askedBefore: money(0),
  }
}

/** With due dates worked out up to the first one that `isEnough`. */
export function filledUntil(books: Books, isEnough: (last: DueDate) => boolean): Books {
  const dues = [...books.dues]
  for (let last = dues.at(-1); last && !isEnough(last); last = dues.at(-1)) {
    dues.push(dueAfter(books.bill, last))
  }
  return { ...books, dues }
}

/** With due dates up to the first one after this month that is not paid. */
export const filled = (books: Books, today: string): Books =>
  filledUntil(
    books,
    (last) => monthOf(last.due) > monthOf(today) && leftOf(last, books.payments) > 0,
  )

export function booksOf(records: RecordSet, bill: Bill, today: string): Books {
  const ofBill = ({ billId, deletedAt }: DueDate | Payment) =>
    billId === bill.id && deletedAt === null
  const dues = records.dues.filter(ofBill).sort((a, b) => a.number - b.number)
  return filled({ bill, dues, payments: records.payments.filter(ofBill) }, today)
}

/** Where the first due date from today on is that is unpaid, also when the bill ended before it. */
export const comingAt = ({ dues, payments }: Books, today: string) =>
  dues.findIndex((one) => one.due >= today && leftOf(one, payments) > 0)

/** The first due date from today on that is unpaid. Undefined only when its due dates are lost. */
export const comingOf = (books: Books, today: string): DueDate | undefined =>
  books.dues[comingAt(books, today)]

/** The due dates before today that are not paid, oldest first. */
export const missedDues = ({ bill, dues, payments }: Books, today: string): DueDate[] =>
  dues.filter((one) => one.due < today && !isAfterEnd(bill, one.due) && leftOf(one, payments) > 0)

/**
 * What a month asks for a due date, and what those before it asked. Each asks what is left of the
 * amount over the months left, rounded up, so that the last ones take a little less and they add up
 * to it. The buffer counts in every month as it is now.
 */
export function asksIn(
  { due, everyMonths, savingFrom, askedBefore }: DueDate,
  amount: number,
  buffer: number,
  month: number,
): { asked: number; ask: number } {
  const whole = withBuffer(money(amount), buffer).amount
  const from = Math.max(monthOf(savingFrom), monthOf(due) - everyMonths)
  const last = Math.max(from, monthOf(due) - 1)
  let asked = withBuffer(askedBefore, buffer).amount
  let ask = 0
  for (let each = from; each <= month; each++) {
    asked += ask
    ask = each <= last ? Math.max(0, Math.ceil((whole - asked) / (last - each + 1))) : 0
  }
  return { asked, ask }
}

/** How saving for one due date goes. */
export interface Saving {
  /** The first day of the first month to save in. */
  readonly from: string
  /** What a month asks: this one while saving, or the first when saving starts later. */
  readonly share: Money
  /** What it adds to this month: its share while saving, and nothing once due or missed. */
  readonly monthly: Money
  /** What should be saved for it by the end of this month, with its buffer. All of it once due or missed. */
  readonly shouldHave: Money
}

function savingOf(one: DueDate, left: number, buffer: number, today: string): Saving {
  const month = monthOf(today)
  const starts = Math.max(monthOf(one.savingFrom), monthOf(one.due) - one.everyMonths)
  const from = periodRange(monthAt(starts)).first
  const whole = withBuffer(money(left), buffer)
  if (one.due < today || monthOf(one.due) <= month) {
    // A buffer is for what may still go up, and what was missed has happened.
    const shouldHave = one.due < today ? money(left) : whole
    return { from, share: money(0), monthly: money(0), shouldHave }
  }
  const { asked, ask } = asksIn(one, left, buffer, Math.max(month, starts))
  const monthly = starts <= month ? ask : 0
  // A price lowered since may need less than the months before it asked.
  const shouldHave = money(Math.min(whole.amount, asked + monthly))
  return { from, share: money(ask), monthly: money(monthly), shouldHave }
}

/** One due date that needs money: missed, due this month, or the next one to save for. */
export interface Due {
  readonly id: string
  readonly bill: Bill
  readonly due: string
  readonly price: Money
  /** What is still to pay of the price. */
  readonly left: Money
  /** How many months it is for. */
  readonly everyMonths: number
  /** The percentage saved on top of the price, or 0. */
  readonly buffer: number
  /** Before today and not paid. */
  readonly overdue: boolean
  readonly saving: Saving
}

export interface SetAside {
  /** Every unpaid due date up to the first one after this month of each bill, soonest first. */
  readonly dues: readonly Due[]
  /** What to set aside this month: the share of each due date being saved for. */
  readonly monthly: Money
  /** What should be saved by the end of this month, missed and due ones in full. */
  readonly shouldHave: Money
}

function duesOf(books: Books, buffer: number, today: string): Due[] {
  const { bill, payments } = books
  const unpaid = books.dues.filter((one) => !isAfterEnd(bill, one.due) && leftOf(one, payments) > 0)
  const next = unpaid.findIndex(({ due }) => monthOf(due) > monthOf(today))
  return (next < 0 ? unpaid : unpaid.slice(0, next + 1)).map((one) => {
    const left = leftOf(one, payments)
    const { id, due, amount: price, everyMonths } = one
    const saving = savingOf(one, left, buffer, today)
    const overdue = due < today
    return { id, bill, due, price, left: money(left), everyMonths, buffer, overdue, saving }
  })
}

/** What to set aside this month, and what is unpaid. */
export function setAside(records: RecordSet, today: string): SetAside {
  const dues = records.bills
    .filter(({ deletedAt }) => deletedAt === null)
    .flatMap((bill) =>
      duesOf(booksOf(records, bill, today), bufferOf(bill, records.settings), today),
    )
    // By id last, so that two devices list two alike the same way.
    .sort(
      (a, b) =>
        a.due.localeCompare(b.due) ||
        a.bill.name.localeCompare(b.bill.name) ||
        a.id.localeCompare(b.id),
    )
  return {
    dues,
    monthly: money(sumOf(dues, ({ saving }) => saving.monthly.amount)),
    shouldHave: money(sumOf(dues, ({ saving }) => saving.shouldHave.amount)),
  }
}
