import { z } from 'zod'
import { isoDay, monthOf } from './period.ts'
import type { Payment, RecordSet } from './records.ts'

/**
 * The rules that records share, about days and payments. Saving refuses what breaks them, an import
 * reports it, and the pages count by the same ones.
 */

/** Whether text is a real day such as 2026-12-17, and not one such as 31-01-2026. */
export const isRealDate = (text: string) => z.iso.date().safeParse(text).success

/**
 * Shows a stored date such as 2026-01-31 as "31 Jan", with the year unless it is from last month to
 * 10 months ahead: those twelve months each have another name, so none is taken for another year.
 * Where only past days show, `monthsBack` leaves the year out for longer.
 * The one way to write a date in text. A date picker keeps the phone's own form. One that is no real
 * date, as in a damaged record, is shown as it is, since such a record still has to be named.
 */
export function showDate(iso: string, today = isoDay(new Date()), monthsBack = 1): string {
  if (!isRealDate(iso)) return iso
  const short = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`))
  const ahead = monthOf(iso) - monthOf(today)
  return ahead >= -monthsBack && ahead <= 10 ? short : `${short} ${iso.slice(0, 4)}`
}

/** Only what has happened is recorded. */
export const isFuture = (day: string, today: string) => day > today

/** Why a next due date is refused, with the last one that is paid. */
export const paidUntilText = (due: string) =>
  `Next due must be after ${showDate(due)}, which is already paid`

/** Whether a payment of something recurring covers a month, counted as monthOf does. */
export const covers = ({ due, months }: { due: string; months: number }, month: number) =>
  monthOf(due) <= month && month < monthOf(due) + months

const isLive = (record: { deletedAt: number | null }) => record.deletedAt === null

/**
 * What saving would refuse, each in words. Two devices can make one without either being wrong, when
 * both pay the same bill, so an import keeps them and says so. What the records alone cannot show is
 * in mergeProblems. `unreadable` has the ids of stored records that were left out because the app
 * cannot read them, so that they are not taken for missing.
 */
export function ruleProblems(
  records: RecordSet,
  today: string,
  unreadable: ReadonlySet<string> = new Set(),
): string[] {
  const problems: string[] = []
  const bills = new Map(records.recurring.map((bill) => [bill.id, bill]))
  const earlier = new Map<string, Payment[]>()
  const payments = records.payments.filter(isLive).sort((a, b) => a.due.localeCompare(b.due))
  for (const payment of payments) {
    const about = `${payment.note}, ${showDate(payment.date, today)}`
    if (isFuture(payment.date, today)) problems.push(`${about}: in the future`)
    const bill = bills.get(payment.billId)
    if (!bill && !unreadable.has(payment.billId)) {
      problems.push(`${about}: its bill is not on this device`)
    }
    // Several top-ups can be for the same due date. paidTooMuch in missed.ts checks those.
    if (payment.missed) continue
    const before = earlier.get(payment.billId) ?? []
    // One from before the first due date was made before that was moved, and covers no more.
    const covered = before.some(
      (other) =>
        other.due === payment.due ||
        (bill && other.due >= bill.firstDue && covers(other, monthOf(payment.due))),
    )
    if (covered) problems.push(`${payment.note}, due ${showDate(payment.due, today)}: paid twice`)
    earlier.set(payment.billId, [...before, payment])
  }
  return problems
}

/**
 * What only the merge brought together, and saving would have refused: a payment of a bill that the
 * other device deleted before. Where either device already had the two together, saving there allowed
 * it, so it is no problem. That also means that each is listed once, by the import that brings it.
 */
export function mergeProblems(
  sides: readonly [local: RecordSet, file: RecordSet],
  merged: RecordSet,
): string[] {
  const indexed = sides.map((side) => ({
    paid: new Set(side.payments.filter(isLive).map(({ id }) => id)),
    deleted: new Set(side.recurring.filter((bill) => !isLive(bill)).map(({ id }) => id)),
  }))
  const bills = new Map(merged.recurring.map((bill) => [bill.id, bill]))
  const problems: string[] = []
  for (const payment of merged.payments.filter(isLive)) {
    const bill = bills.get(payment.billId)
    if (!bill || bill.deletedAt === null) continue
    const known = indexed.some(({ paid, deleted }) => paid.has(payment.id) && deleted.has(bill.id))
    if (!known && payment.updatedAt > bill.deletedAt) {
      problems.push(`${payment.note}, ${showDate(payment.date)}: its bill was deleted`)
    }
  }
  return problems
}
