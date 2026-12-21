import type { CSSProperties } from 'react'
import { monthName, type MonthPeriod } from '../domain/period.ts'
import { showDate } from '../domain/rules.ts'

/** The day before one such as 2026-12-17. */
export function dayBeforeThis(day: string): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

/** For a figure that gets smaller instead of breaking. The styles need how long it is. */
export const fitted = (figure: string) => ({ '--length': figure.length }) as CSSProperties

/** Such as "20 Dec", with the year when it is not this one. */
export const dueDay = showDate

/** Such as "December", with the year when it is not this one. */
export const periodShort = ({ year, month }: MonthPeriod, today: string) =>
  year === Number(today.slice(0, 4))
    ? (monthName(year, month).split(' ')[0] ?? '')
    : monthName(year, month)
