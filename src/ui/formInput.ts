import { ZodError } from 'zod'
import { formatDigits, parseRupiah, type Money } from '../domain/money.ts'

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
  const amount = parseRupiah(typed)
  if (!amount) throw new FormError(notRupiah(label))
  return amount
}

/** An amount for filling an input, or nothing. */
export const amountText = (amount: Money | undefined) => (amount ? formatDigits(amount) : '')
