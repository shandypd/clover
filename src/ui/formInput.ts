import { ZodError } from 'zod'
import {
  formatDigits,
  isTooMuch,
  MAX_ENTRY,
  money,
  parseRupiah,
  type Money,
} from '../domain/money.ts'
import { MOST_BUFFER } from '../domain/records.ts'
import { showDate } from '../domain/rules.ts'

/** A mistake in what was typed, explained in the user's words. */
export class FormError extends Error {}

export function explain(error: unknown): string[] {
  if (error instanceof ZodError) return [...new Set(error.issues.map((issue) => issue.message))]
  return [error instanceof Error ? error.message : 'Something went wrong. Nothing was saved.']
}

export const text = (form: FormData, name: string) => {
  const entry = form.get(name)
  return typeof entry === 'string' ? entry.trim() : ''
}

/**
 * Digits as they are typed, with their thousands: "1500000" becomes "1.500.000". Anything else stays
 * as it is, to be refused when saved, and so does pasted text that is not clearly whole rupiah.
 */
export function groupThousands(typed: string, pasted = false): string {
  if (!/^\d[\d.]*$/.test(typed) || (pasted && !parseRupiah(typed))) return typed
  const digits = typed.replaceAll('.', '').replace(/^0+(?=\d)/, '')
  return digits.replace(/\B(?=(\d{3})+$)/g, '.')
}

const notRupiah = (label: string) => `${label}: enter whole rupiah, like 1.500.000`

export function readAmount(form: FormData, name: string, label: string): Money | null {
  const typed = text(form, name)
  if (!typed) return null
  if (isTooMuch(typed)) {
    throw new FormError(`${label}: the most is ${formatDigits(money(MAX_ENTRY))}`)
  }
  const amount = parseRupiah(typed)
  if (!amount) throw new FormError(notRupiah(label))
  return amount
}

/** Asks about a payment of more than a year ago, as its year may be mistyped. Not when it was that already. */
export function isSureOfDay(day: string, before: string | undefined, today: string): boolean {
  const aYearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`
  if (!day || day === before || day >= aYearAgo) return true
  return window.confirm(`Paid on ${showDate(day, today)}? That is more than a year ago.`)
}

/** An amount for filling an input, or nothing. */
export const amountText = (amount: Money | undefined) => (amount ? formatDigits(amount) : '')

/** Whole percent, also typed as "10%". Null for anything else, such as "2,5", instead of guessing. */
export function parsePercent(input: string): number | null {
  const digits = /^(\d+)\s*%?$/.exec(input.trim())?.[1]
  const percent = Number(digits)
  return digits && percent <= MOST_BUFFER ? percent : null
}

/** Null when the field is empty. */
export function readPercent(form: FormData, name: string): number | null {
  const typed = text(form, name)
  if (!typed) return null
  const percent = parsePercent(typed)
  if (percent === null) {
    throw new FormError(`Percent: enter a whole number from 0 to ${MOST_BUFFER}`)
  }
  return percent
}

/** The buffer of a bill, from BufferField. Null follows the default one. */
export function readBuffer(form: FormData): number | null {
  const kind = text(form, 'bufferKind')
  if (kind === 'default') return null
  if (kind === 'none') return 0
  const own = readPercent(form, 'buffer')
  // A space passes for something typed in the browser's own check.
  if (own === null) throw new FormError('Enter: Percent on top of the price')
  return own
}
