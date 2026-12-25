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

/** A sum of several, so it may be above the most that one entry can be. */
const sumSchema = z.strictObject({ ...moneySchema.shape, amount: z.number().int().nonnegative() })

/**
 * Something paid again and again, such as a subscription or a yearly car tax. It says what the due
 * dates still to be made are like. Each one keeps its own date and amount in `dues`, so an edit here
 * changes nothing that is past.
 */
export const billSchema = z.strictObject({
  ...recordFields,
  name: z.string().trim().min(1, 'Enter a name').max(200),
  amount: positiveMoney,
  everyMonths: monthCount,
  /** The day of the month it is due on. Months that are too short have it on their last day. */
  dayOfMonth: z.number().int().min(1).max(31),
  /** Nothing is due after this day. Null while it goes on. */
  endDate: day('Ends on').nullable(),
  /** Its own buffer, where 0 is none. Null follows the default one in the settings. */
  buffer: bufferPercent.nullable(),
})

export type Bill = z.infer<typeof billSchema>

/** What is typed in for a bill. */
export const billDraftSchema = billSchema
  .pick({ name: true, amount: true, everyMonths: true, endDate: true, buffer: true })
  .extend({ due: day('Next due') })

/**
 * One due date of a bill. What is left of it is its amount, less what payments put towards it, so
 * that is worked out and never stored. The ones after the last stored are worked out from the bill,
 * and stored once something is saved. See dues.ts.
 */
export const dueDateSchema = z
  .strictObject({
    ...recordFields,
    billId: z.string().min(1).max(100),
    /** Counts the due dates of a bill, in their order. */
    number: z.number().int().nonnegative(),
    due: day('Next due'),
    /** What it costs. For one that turned out not to be owed, only what was paid. */
    amount: sumSchema,
    /** How many months it is for. */
    everyMonths: monthCount,
    /** The first day of the month that saving for it may start in, or was last edited in. */
    savingFrom: day('The start'),
    /** What the months before that asked for it, without a buffer. */
    askedBefore: sumSchema,
  })
  .refine(({ id, billId, number }) => id === dueId(billId, number), 'The due date has another id')

export type DueDate = z.infer<typeof dueDateSchema>

/** The same on every device, so that merging finds the due dates that each has made. */
export const dueId = (billId: string, number: number) => `${billId}:${number}`

/** One payment of a bill, and what it put towards each due date. */
export const paymentSchema = z
  .strictObject({
    ...recordFields,
    /** The day it was paid. */
    date: day('Date'),
    amount: moneySchema,
    billId: z.string().min(1),
    /**
     * In the order of the due dates. Together it can be more than was paid, when the rest was not
     * owed, or less, when more was paid than was left.
     */
    paidTo: z.array(z.strictObject({ dueId: z.string().min(1), amount: sumSchema })).min(1),
    /** Any amount towards what was missed. Otherwise it pays whole due dates, whatever they cost. */
    towardsMissed: z.boolean(),
    /**
     * The price of the bill that this payment replaced with its own, to correct or take back with it.
     * Null when it left the price as it was.
     */
    replaced: z.strictObject({ amount: positiveMoney, everyMonths: monthCount }).nullable(),
    /** The bill's name when it was paid, so that it is still named once the bill is deleted. */
    note,
  })
  // Nothing at all is paid only for what was missed and turned out not to be owed.
  .refine(
    ({ amount, paidTo, towardsMissed }) =>
      amount.amount > 0 || (towardsMissed && paidTo.some((part) => part.amount.amount > 0)),
    'Enter an amount above 0',
  )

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
  bills: z.array(billSchema),
  dues: z.array(dueDateSchema),
  payments: z.array(paymentSchema),
  settings: z.array(settingsSchema),
}

export interface RecordSet {
  bills: Bill[]
  dues: DueDate[]
  payments: Payment[]
  /** Empty until a setting is changed, and one record after that. */
  settings: Settings[]
}

export type TableName = keyof RecordSet
export const TABLE_NAMES = Object.keys(recordSetFields) as TableName[]
