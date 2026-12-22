import type { Table } from 'dexie'
import type { z } from 'zod'
import { sameContent } from '../domain/merge.ts'
import { isoDay } from '../domain/period.ts'
import {
  SELF,
  SETTINGS_ID,
  paymentSchema,
  recurringSchema,
  settingsSchema,
  type Payment,
  type RecordSet,
  type Recurring,
  type Settings,
  type TableName,
} from '../domain/records.ts'
import { monthOf } from '../domain/period.ts'
import { dueBefore, lastPayment, nextDue } from '../domain/recurring.ts'
import { covers, isFuture, showDate } from '../domain/rules.ts'
import type { CloverDatabase } from './db.ts'

interface Stored {
  id: string
  ownerId: string
  createdAt: number
  updatedAt: number
  deletedAt: number | null
}

type Draft<T> = Omit<T, keyof Stored>
export type PaymentDraft = Draft<Payment>
export type RecurringDraft = Draft<Recurring>

/** Always later than the previous edit, even if the device clock was moved back. */
const nextEditTime = (previous?: { updatedAt: number }) =>
  Math.max(Date.now(), (previous?.updatedAt ?? -1) + 1)

/** The fields every record has, for saving it. When it was added and whose it is never change. */
function storedFields(id: string, existing: Stored | undefined): Stored {
  const now = nextEditTime(existing)
  return {
    id,
    ownerId: existing?.ownerId ?? SELF,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    deletedAt: null,
  }
}

/** Throws for a day after today, unless the record already had it, so it can still be corrected. */
function refuseFuture(day: string, before: string | null | undefined, label: string) {
  if (day !== before && isFuture(day, isoDay(new Date()))) {
    throw new Error(`${label} cannot be in the future`)
  }
}

const changedError = () =>
  new Error('This was changed elsewhere, so not saved. Close and open it again.')

/**
 * Saves a record. Pass the edit time the form was filled from, so that it cannot overwrite a
 * change made since then. `check` runs first, in the same transaction, and throws to refuse.
 */
async function save<K extends TableName>(
  db: CloverDatabase,
  name: K,
  schema: z.ZodType<RecordSet[K][number]>,
  id: string | null,
  draft: Draft<RecordSet[K][number]>,
  seen: number | undefined,
  check: (existing: RecordSet[K][number] | undefined) => Promise<unknown> = () => Promise.resolve(),
): Promise<string> {
  const table = db.table<RecordSet[K][number], string>(name)
  return db.transaction('rw', db.recordTables, async () => {
    const existing = id === null ? undefined : await table.get(id)
    if (id !== null && (!existing || existing.deletedAt !== null)) {
      throw new Error('This entry was deleted')
    }
    if (seen !== undefined && seen !== existing?.updatedAt) throw changedError()
    await check(existing)
    return put(table, schema, existing?.id ?? crypto.randomUUID(), draft, existing)
  })
}

/** Checks and stores a record, in the transaction it was read in. */
async function put<T extends Stored>(
  table: Table<T, string>,
  schema: z.ZodType<T>,
  id: string,
  draft: Draft<T>,
  existing: T | undefined,
): Promise<string> {
  const edited = schema.parse({ ...draft, ...storedFields(id, existing) })
  // An untouched record keeps its edit time. Otherwise it would beat a real edit in a backup from another device.
  if (existing && sameContent({ ...edited, updatedAt: existing.updatedAt }, existing)) {
    return existing.id
  }
  await table.put(edited)
  return edited.id
}

/** Marks the record as deleted, so that importing a backup carries the deletion to other devices. */
async function remove(db: CloverDatabase, name: TableName, id: string): Promise<void> {
  const table = db.table<Stored, string>(name)
  await db.transaction('rw', table, async () => {
    const record = await table.get(id)
    if (!record || record.deletedAt !== null) return
    const time = nextEditTime(record)
    const deleted = { ...record, updatedAt: time, deletedAt: time }
    await table.put(deleted)
  })
}

/** A payment of a bill. Only the next one due can be paid, so that none is paid twice or skipped. */
export const savePayment = (
  db: CloverDatabase,
  id: string | null,
  draft: PaymentDraft,
  seen?: number,
) =>
  save(db, 'payments', paymentSchema, id, draft, seen, async (existing) => {
    refuseFuture(draft.date, existing?.date, 'The date')
    const payments = await db.payments.toArray()
    const bill = await db.recurring.get(draft.billId)
    // One that already overlaps, as after an import, can still be corrected within what it covered.
    if (!existing || !coversNoMore(draft, existing))
      refuseOverlap(draft, existing?.id, bill, payments)
    if (draft.billId === existing?.billId && draft.due === existing.due) return
    if (!bill || bill.deletedAt !== null) throw new Error('This bill was deleted')
    if (nextDue(bill, payments) !== draft.due) throw changedError()
  })

/** Whether a payment covers only months of the same bill that it covered already. */
const coversNoMore = (draft: PaymentDraft, existing: Payment) =>
  draft.billId === existing.billId &&
  draft.due >= existing.due &&
  monthOf(draft.due) + draft.months <= monthOf(existing.due) + existing.months

/** Throws when a payment would cover the due date of a later one of the same bill. */
function refuseOverlap(
  draft: PaymentDraft,
  id: string | undefined,
  bill: Recurring | undefined,
  payments: readonly Payment[],
) {
  // One from before the first due date was made before that was moved, and covers no more.
  if (bill && draft.due < bill.firstDue) return
  const later = payments
    .filter((other) => other.billId === draft.billId && other.id !== id && other.deletedAt === null)
    .filter((other) => other.due > draft.due && covers(draft, monthOf(other.due)))
    .sort((a, b) => a.due.localeCompare(b.due))[0]
  if (!later) return
  const most = monthOf(later.due) - monthOf(draft.due)
  throw new Error(
    `${showDate(later.due)} is paid already. Choose ${most} month${most === 1 ? '' : 's'} or fewer.`,
  )
}

/** The bill is due again for what the payment covered. */
export const deletePayment = (db: CloverDatabase, id: string) => remove(db, 'payments', id)

/** A recurring payment. Nothing moves until one is paid. */
export const saveRecurring = (
  db: CloverDatabase,
  id: string | null,
  draft: RecurringDraft,
  seen?: number,
) =>
  save(db, 'recurring', recurringSchema, id, draft, seen, async (existing) => {
    if (!existing || draft.firstDue === existing.firstDue) return
    const last = lastPayment(existing, await db.payments.toArray())
    if (!last || draft.firstDue > last.due) return
    // The last payment given when adding the bill has a due date the user never typed, so it follows.
    if (last.due === dueBefore(existing)) {
      await save(
        db,
        'payments',
        paymentSchema,
        last.id,
        { ...last, due: dueBefore(draft) },
        undefined,
      )
      return
    }
    throw new Error(`Next due must be after ${showDate(last.due)}, which is already paid`)
  })

/**
 * A new bill that was already paid before: its last payment is saved with it, at its price and for
 * one period, for the due date one period before the next. Saving then counts from that payment.
 */
export const addPaidBill = (db: CloverDatabase, draft: RecurringDraft, lastPaid: string) =>
  db.transaction('rw', db.recordTables, async () => {
    refuseFuture(lastPaid, null, 'Last paid')
    if (lastPaid >= draft.firstDue) {
      throw new Error(`Last paid must be before ${showDate(draft.firstDue)}, when it is due next`)
    }
    const billId = await saveRecurring(db, null, draft)
    const payment: PaymentDraft = {
      date: lastPaid,
      amount: draft.amount,
      billId,
      due: dueBefore(draft),
      months: draft.everyMonths,
      setsPrice: false,
      note: draft.name,
    }
    await save(db, 'payments', paymentSchema, null, payment, undefined)
    return billId
  })

/** Payments already made stay, so that a backup still has them. */
export const deleteRecurring = (db: CloverDatabase, id: string) => remove(db, 'recurring', id)

/** What is set for the whole app. `seen` is its edit time when the form was filled, if it was stored. */
export const saveSettings = (
  db: CloverDatabase,
  draft: Draft<Settings>,
  seen: number | undefined,
) =>
  db.transaction('rw', db.settings, async () => {
    const table = db.table<Settings, string>('settings')
    const existing = await table.get(SETTINGS_ID)
    if (seen !== existing?.updatedAt) throw changedError()
    return put(table, settingsSchema, SETTINGS_ID, draft, existing)
  })
