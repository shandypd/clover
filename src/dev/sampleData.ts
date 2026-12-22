import { money } from '../domain/money.ts'
import { monthAt, monthOf, periodRange } from '../domain/period.ts'
import { SELF, emptyRecordSet, type RecordSet, type Recurring } from '../domain/records.ts'
import { nextDue, termsAt } from '../domain/recurring.ts'

/**
 * Made-up bills, each paid on its due date up to today, to test with. They are always the same for
 * the same day.
 */

const SIZES = { typical: { wholeMonths: 6 }, heavy: { wholeMonths: 60 } } as const

export type SampleSize = keyof typeof SIZES

/** A day of a month counted as monthOf does. */
const dayIn = (month: number, day: number) =>
  `${periodRange(monthAt(month)).first.slice(0, 8)}${String(day).padStart(2, '0')}`

/** The day of the month of a bill that is due within a week. Every month has the days up to 28. */
function soonAfter(today: string): number {
  const inThreeDays = Number(today.slice(8)) + 3
  return inThreeDays <= 28 ? inThreeDays : 1
}

export function sampleData(size: SampleSize, today: string): RecordSet {
  const records = emptyRecordSet()
  const firstMonth = monthOf(today) - SIZES[size].wholeMonths
  const firstDay = dayIn(firstMonth, 1)

  let made = 0
  /** The fields of every record. Each is a moment after the one before it. */
  const added = (day: string) => {
    made += 1
    // Counted from a day early, so that it is in the past wherever the phone is.
    const createdAt = Date.parse(`${day}T00:00:00Z`) - 86_400_000 + made
    return { id: `sample-${made}`, ownerId: SELF, createdAt, updatedAt: createdAt, deletedAt: null }
  }

  const bill = (
    name: string,
    amount: number,
    everyMonths: number,
    firstDue: string,
  ): Recurring => ({
    ...added(firstDay),
    name,
    startDate: firstDay,
    firstDue,
    amount: money(amount),
    everyMonths,
    changes: [],
    endDate: null,
    buffer: null,
  })
  records.recurring.push(
    bill('Rent', 2_500_000, 1, dayIn(firstMonth, 5)),
    bill('Internet', 350_000, 1, dayIn(firstMonth, 20)),
    bill('Phone plan', 100_000, 1, dayIn(firstMonth, soonAfter(today))),
    bill('Netflix', 186_000, 1, dayIn(firstMonth, 15)),
    bill('Health insurance', 2_400_000, 12, dayIn(firstMonth + 2, 12)),
    bill('Car tax', 2_400_000, 12, dayIn(firstMonth + 4, 9)),
  )

  // Each one is paid on its due date, which keeps them in order of time.
  const dues = () =>
    records.recurring
      .map((one) => ({ one, due: nextDue(one, records.payments) }))
      .filter(({ due }) => due <= today)
      .sort((a, b) => a.due.localeCompare(b.due))
  for (let next = dues()[0]; next; next = dues()[0]) {
    const { one, due } = next
    const { amount, everyMonths } = termsAt(one, records.payments, due)
    records.payments.push({
      ...added(due),
      date: due,
      amount,
      billId: one.id,
      due,
      months: everyMonths,
      setsPrice: false,
      note: one.name,
    })
  }
  return records
}
