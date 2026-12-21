/** A month, for counting due dates and what to set aside by when. */
export interface MonthPeriod {
  readonly kind: 'month'
  readonly year: number
  readonly month: number
}

const pad = (part: number) => String(part).padStart(2, '0')

/** A day such as 2026-12-17, in the device's own time zone. */
export function isoDay(date: Date): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(pad).join('-')
}

/** The last day of a month, where month runs from 1 to 12. */
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()

export function monthRange(year: number, month: number): { first: string; last: string } {
  return {
    first: `${year}-${pad(month)}-01`,
    last: `${year}-${pad(month)}-${pad(lastDay(year, month))}`,
  }
}

/** The first and last day of a month, such as 2026-12-01 and 2026-12-31. */
export const periodRange = ({ year, month }: MonthPeriod) => monthRange(year, month)

/** The month of a day such as 2026-12-17, as a number to count months with. */
export const monthOf = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1

/** The month with such a number. */
export const monthAt = (index: number): MonthPeriod => ({
  kind: 'month',
  year: Math.floor(index / 12),
  month: (index % 12) + 1,
})

/** The month that holds a day such as 2026-12-17. */
export const periodOf = (day: string): MonthPeriod => monthAt(monthOf(day))

/** Such as "December 2026". */
export function monthName(year: number, month: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, 1)))
}
