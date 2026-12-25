import type { CSSProperties } from 'react'
import { clearedBy } from '../domain/changes.ts'
import { monthName, type MonthPeriod } from '../domain/period.ts'
import type { Payment } from '../domain/records.ts'
import { showDate } from '../domain/rules.ts'

/** The day before one such as 2026-12-17. */
export function dayBeforeThis(day: string): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

/** For a figure that gets smaller instead of breaking. The styles need how long it is. */
export const fitted = (figure: string) => ({ '--length': figure.length }) as CSSProperties

/** For a bar filled as far as a part of a whole. */
export const partOf = (part: number, whole: number) => ({ '--part': part / whole }) as CSSProperties

/** Such as "20 Dec", with the year when it is far off, or long past. */
export const dueDay = showDate

/** Keeps a day and its month together where a line breaks, as a very large price makes it do. */
export const unbroken = (day: string) => day.replace(' ', '\u00a0')

/** A day that something missed was due. All are past, so the year shows only from 11 months ago. */
export const missedDay = (day: string, today: string) => unbroken(showDate(day, today, 10))

/** How many payments of a bill were missed, and since when. */
export const missedText = (count: number, oldest: string, today: string) =>
  count > 1
    ? `${count} payments, since ${missedDay(oldest, today)}`
    : `Due ${missedDay(oldest, today)}`

/** What a payment towards what was missed was for. It has no month, as such payments count together. */
export const topUpText = (payment: Payment) =>
  clearedBy(payment) > 0 ? 'Cleared what was missed' : 'For what was missed'

/** The two figures of a month, in the same words wherever they show. */
export const THIS_MONTH = 'Set aside this month'
export const TARGET = 'Target'

/** A buffer on its own, such as in the settings. */
export const percentText = (percent: number) => (percent === 0 ? 'None' : `${percent}%`)

/** When a bill ends, or ended. Nothing is due after that day. */
export const endText = (endDate: string, today: string) =>
  endDate < today
    ? `Ended ${dueDay(endDate, today)}`
    : endDate === today
      ? 'Ends today'
      : `Ends ${dueDay(endDate, today)}`

/** Such as "December", with the year when it is not this one. */
export const periodShort = ({ year, month }: MonthPeriod, today: string) =>
  year === Number(today.slice(0, 4))
    ? (monthName(year, month).split(' ')[0] ?? '')
    : monthName(year, month)

/** The time that an amount is for, such as "per 3 months". */
export const perText = (months: number) =>
  months === 1 ? 'per month' : months === 12 ? 'per year' : `per ${months} months`

/** How often a bill comes, such as "Every 3 months". Only for choosing it: beside an amount it is "per". */
export const oftenLabel = (months: number) =>
  months === 1 ? 'Every month' : months === 12 ? 'Every year' : `Every ${months} months`
