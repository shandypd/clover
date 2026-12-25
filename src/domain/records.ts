import { z } from 'zod'
import { CURRENCY_DECIMALS, MAX_ENTRY, type Currency } from './money.ts'

/** The only person for now. A spouse becomes a second owner later. */
export const SELF = 'self'

const timestamp = z.number().int().nonnegative()

const moneySchema = z.strictObject({
  // The same limit as when typed, so that a backup cannot hold what the pages cannot add up.
  amount: z.number().int().nonnegative().max(MAX_ENTRY),
  currency: z.enum(Object.keys(CURRENCY_DECIMALS) as [Currency, ...Currency[]]),
})

const positiveMoney = moneySchema.refine((value) => value.amount > 0, 'Enter an amount above 0')

/** A date from 1900 to 2200, since 0206 typed for 2026 is a real date too. */
const day = (label: string) => {
  const message = `Enter a date such as 31-01-2026 for: ${label}`
  return z.iso.date(message).refine((date) => date >= '1900' && date < '2201', message)
}

const note = z.string().trim().max(200)

const monthCount = z
  .number()
  .int()
  .min(1, 'Enter 1 month or more')
  .max(120, 'Enter 120 months or fewer')

/** A buffer in whole percent. More than the price again can only be a typing mistake. */
export const MOST_BUFFER = 100
const bufferMessage = `Buffer: enter a whole number from 0 to ${MOST_BUFFER}`
const bufferPercent = z
  .number(bufferMessage)
  .int(bufferMessage)
  .min(0, bufferMessage)
  .max(MOST_BUFFER, bufferMessage)

const recordFields = {
  id: z.string().min(1).max(100),
  ownerId: z.string().min(1).max(100),
  /** When it was added. Never changed after that, so that an edit does not move it in a list. */
  createdAt: timestamp,
  updatedAt: timestamp,
  deletedAt: timestamp.nullable(),
}

/** What a recurring payment costs, and how often. */
const termsFields = { amount: positiveMoney, everyMonths: monthCount }

/** A sum of several, so it may be above the most that one entry can be. */
const sumSchema = z.strictObject({ ...moneySchema.shape, amount: z.number().int().nonnegative() })

/**
 * Something paid again and again, such as a subscription or a yearly car tax. Only a plan: it moves
 * no money until a payment of it is recorded.
 */
export const recurringSchema = z
  .strictObject({
    ...recordFields,
    name: z.string().trim().min(1, 'Enter a name').max(200),
    /** The day it was added. Its monthly share counts from that month on. */
    startDate: day('The start'),
    /** The due date the others are counted from. Moving the next due date moves this. */
    firstDue: day('Next due'),
    /** The price before any change. */
    ...termsFields,
    /**
     * Later prices, in the order they were set, each for the due dates from a day on. Of two for the
     * same due date the last counts, and the other is kept for the months that saved for it.
     * Those set by a payment are kept with that payment instead.
     */
    changes: z.array(
      z.strictObject({
        from: day('The new price'),
        /** A day in the month it was made known. Left out when that is the month of `from`. */
        knownFrom: day('The new price').optional(),
        ...termsFields,
        setAt: z.number(),
      }),
    ),
    /**
     * The day of the month it is due on, when that of `firstDue` is an earlier one because its month is
     * too short.
     */
    dayOfMonth: z.number().int().min(29).max(31).optional(),
    /**
     * Due dates before `firstDue`, once what is coming was edited while some were missed, since that
     * leaves what was already due as it was. Those paid are here too, to be due again when that payment
     * goes. Each has the first due date that counted then, and its price once an edit would change it.
     */
    missed: z
      .array(
        z.strictObject({
          due: day('Due date'),
          firstDue: day('Due date'),
          everyMonths: monthCount,
          amount: positiveMoney.optional(),
        }),
      )
      .optional(),
    /**
     * What the months before `month` asked for one due date, without a buffer. Kept when its date, how
     * often it comes or its end changes, since what they asked cannot be worked out from the bill after.
     */
    askedBefore: z
      .strictObject({ due: day('Due date'), month: day('The month'), amount: sumSchema })
      .optional(),
    /** Nothing is due after this day. Null while it goes on. */
    endDate: day('Ends on').nullable(),
    /** Its own buffer, where 0 is none. Null follows the default one in the settings. */
    buffer: bufferPercent.nullable(),
  })
  .refine(
    ({ changes }) =>
      changes.every(({ setAt }, index) => setAt > (changes[index - 1]?.setAt ?? -Infinity)),
    { path: ['changes'], message: 'Prices must be in the order they were set' },
  )

export type Recurring = z.infer<typeof recurringSchema>

/**
 * One payment of a bill: the due date it pays, and how many months it covers from that date's month
 * on. With `setsPrice`, the ones after it cost the same and come as often, or every `everyMonths` at
 * the same price a month, once the months it covers were corrected. The price is read from here, so
 * correcting or deleting this payment corrects it too.
 *
 * With `missed` it is a top-up: any amount towards what was missed, the oldest first. What it covers is
 * worked out, as topUps.ts says, and `due` and `months` are those of the oldest.
 */
export const paymentSchema = z
  .strictObject({
    ...recordFields,
    /** The day it was paid. */
    date: day('Date'),
    amount: moneySchema,
    billId: z.string().min(1),
    due: day('Due date'),
    /** Made when adding the bill, for a due date that was worked out and not typed by the user. */
    dueFilledIn: z.literal(true).optional(),
    months: monthCount,
    setsPrice: z.boolean(),
    everyMonths: monthCount.optional(),
    /** The due dates that were missed and not cleared when it was paid, oldest first. */
    missed: z.array(day('Due date')).min(1).optional(),
    /** What was left of them before it. */
    left: sumSchema.optional(),
    /** What was left after it and not owed, as the real bills came to less. */
    waived: sumSchema.optional(),
    /** The bill's name when it was paid, so that it is still named once the bill is deleted. */
    note,
  })
  // Nothing at all is paid only for what turned out not to be owed.
  .refine(({ amount, waived }) => amount.amount > 0 || waived, 'Enter an amount above 0')

export type Payment = z.infer<typeof paymentSchema>

/** The one record of settings has the same id on every device, so that merging finds it. */
export const SETTINGS_ID = 'settings'

export const settingsSchema = z.strictObject({
  ...recordFields,
  id: z.literal(SETTINGS_ID),
  /** The buffer of every bill without its own. */
  buffer: bufferPercent,
})

export type Settings = z.infer<typeof settingsSchema>

/** Everything the app stores. Backups use the same shape. */
export const recordSetFields = {
  recurring: z.array(recurringSchema),
  payments: z.array(paymentSchema),
  settings: z.array(settingsSchema),
}

export interface RecordSet {
  recurring: Recurring[]
  payments: Payment[]
  /** Empty until a setting is changed, and one record after that. */
  settings: Settings[]
}

export type TableName = keyof RecordSet
export const TABLE_NAMES = Object.keys(recordSetFields) as TableName[]

/** A record set with nothing in it. */
export const emptyRecordSet = (): RecordSet => ({ recurring: [], payments: [], settings: [] })
