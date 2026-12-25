/**
 * Amounts are whole numbers of a currency's smallest unit that we track, never decimals.
 * Rupiah is tracked in whole rupiah. To add a currency, list its decimal places here.
 */
export const CURRENCY_DECIMALS = { IDR: 0 } as const

export type Currency = keyof typeof CURRENCY_DECIMALS

export interface Money {
  readonly amount: number
  readonly currency: Currency
}

export function money(amount: number, currency: Currency = 'IDR'): Money {
  if (!Number.isSafeInteger(amount)) throw new RangeError('Amount must be a safe whole number')
  return { amount, currency }
}

export function formatMoney({ amount, currency }: Money): string {
  const decimals = CURRENCY_DECIMALS[currency]
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(amount / 10 ** decimals)
}

/** Digits only, such as "1.500.000", for filling an input. */
export function formatDigits({ amount }: Money): string {
  return new Intl.NumberFormat('id-ID').format(amount)
}

/** Far above any real entry, yet low enough that adding hundreds of them stays exact. */
export const MAX_ENTRY = 10_000_000_000_000

/**
 * Reads typed rupiah such as "1500000", "1.500.000" or "Rp 1.500.000".
 * Returns null for anything ambiguous, such as "1.5" or "1,500", instead of guessing, and for
 * anything above MAX_ENTRY, which can only be a typing mistake.
 */
export function parseRupiah(input: string): Money | null {
  const amount = wholeRupiah(input)
  return amount !== null && amount <= MAX_ENTRY ? money(amount) : null
}

/** Whether it is clearly an amount, but above MAX_ENTRY. */
export const isTooMuch = (input: string) => (wholeRupiah(input) ?? 0) > MAX_ENTRY

function wholeRupiah(input: string): number | null {
  const text = input.trim().replace(/^rp\.?\s*/i, '')
  if (!/^(\d+|\d{1,3}(\.\d{3})+)$/.test(text)) return null
  return Number(text.replaceAll('.', ''))
}
