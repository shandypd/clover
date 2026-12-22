import { money, type Money } from './money.ts'
import type { Recurring, Settings } from './records.ts'

/**
 * A buffer is a percentage saved on top of the price, in case a bill goes up. It counts as if it had
 * always been there, so the target grows at once when one is added. It never changes the price itself.
 */

/** The buffer of every bill without its own. 0 when there is none. */
export const defaultBuffer = (settings: readonly Settings[]): number => settings[0]?.buffer ?? 0

/** The percentage that counts for a bill: its own, also when that is none, or the default one. */
export const bufferOf = (bill: Pick<Recurring, 'buffer'>, settings: readonly Settings[]): number =>
  bill.buffer ?? defaultBuffer(settings)

/** An amount with its buffer on top, rounded up to a whole. */
export const withBuffer = ({ amount, currency }: Money, buffer: number): Money =>
  money(Math.ceil((amount * (100 + buffer)) / 100), currency)
