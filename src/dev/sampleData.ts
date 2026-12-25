import { newBill, paid, type Stored } from '../domain/changes.ts'
import { filled, missedDues } from '../domain/dues.ts'
import { money } from '../domain/money.ts'
import { monthAt, monthOf, periodRange } from '../domain/period.ts'
import { SELF, type RecordSet } from '../domain/records.ts'

/**
 * Made-up bills, each paid on its due date up to today, to test with. They are always the same for
 * the same day.
 */

const SIZES = { typical: { wholeMonths: 6 }, heavy: { wholeMonths: 60 } } as const

export type SampleSize = keyof typeof SIZES

/** A day of a month counted as monthOf does. */
const dayIn = (month: number, day: number) =>
  `${periodRange(monthAt(month)).first.slice(0, 8)}${String(day).padStart(2, '0')}`

/** The day after one, since what is due today is not missed yet. */
const dayAfter = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

/** The day of the month of a bill that is due within a week. Every month has the days up to 28. */
function soonAfter(today: string): number {
  const inThreeDays = Number(today.slice(8)) + 3
  return inThreeDays <= 28 ? inThreeDays : 1
}

export function sampleData(size: SampleSize, today: string): RecordSet {
  const firstMonth = monthOf(today) - SIZES[size].wholeMonths
  const firstDay = dayIn(firstMonth, 1)

  let made = 0
  /** The fields of every record. Each is a moment after the one before it. */
  const added = (day: string): Stored => {
    made += 1
    // Counted from a day early, so that it is in the past wherever the phone is.
    const createdAt = Date.parse(`${day}T00:00:00Z`) - 86_400_000 + made
    return { id: `sample-${made}`, ownerId: SELF, createdAt, updatedAt: createdAt, deletedAt: null }
  }

  const bill = (name: string, amount: number, everyMonths: number, due: string) => {
    const draft = { name, amount: money(amount), everyMonths, due, endDate: null, buffer: null }
    return newBill(added(firstDay), draft, null, firstDay)
  }
  const books = [
    bill('Rent', 2_500_000, 1, dayIn(firstMonth, 5)),
    bill('Internet', 350_000, 1, dayIn(firstMonth, 20)),
    bill('Phone plan', 100_000, 1, dayIn(firstMonth, soonAfter(today))),
    bill('Netflix', 186_000, 1, dayIn(firstMonth, 15)),
    bill('Health insurance', 2_400_000, 12, dayIn(firstMonth + 2, 12)),
    bill('Car tax', 2_400_000, 12, dayIn(firstMonth + 4, 9)),
  ].map((one) => {
    // Each one is paid on its due date.
    let now = one
    for (;;) {
      const [due] = missedDues(filled(now, dayAfter(today)), dayAfter(today))
      if (!due) return now
      const { due: date, amount, everyMonths: months } = due
      now = paid(filled(now, date), added(date), { date, amount, months }, date)
    }
  })
  return {
    bills: books.map((one) => one.bill),
    dues: books.flatMap((one) => one.dues),
    payments: books.flatMap((one) => one.payments),
    settings: [],
  }
}
