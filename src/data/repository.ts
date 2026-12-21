import type { z } from 'zod'
import { sameContent } from '../domain/merge.ts'
import { isoDay } from '../domain/period.ts'
import {
  SELF,
  paymentSchema,
  recurringSchema,
  type Payment,
  type RecordSet,
  type Recurring,
  type TableName,
} from '../domain/records.ts'
import { lastPaidDue, nextDue } from '../domain/recurring.ts'
import { isFuture, showDate } from '../domain/rules.ts'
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
    const edited = schema.parse({
      ...draft,
      ...storedFields(existing?.id ?? crypto.randomUUID(), existing),
    })
    // An untouched record keeps its edit time. Otherwise it would beat a real edit in a backup from another device.
    if (existing && sameContent({ ...edited, updatedAt: existing.updatedAt }, existing)) {
      return existing.id
    }
    await table.put(edited)
    return edited.id
  })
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
    if (draft.billId === existing?.billId && draft.due === existing.due) return
    const bill = await db.recurring.get(draft.billId)
    if (!bill || bill.deletedAt !== null) throw new Error('This bill was deleted')
    if (nextDue(bill, await db.payments.toArray()) !== draft.due) throw changedError()
  })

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
    const paid = lastPaidDue(existing, await db.payments.toArray())
    if (paid && draft.firstDue <= paid) {
      throw new Error(`Next due must be after ${showDate(paid)}, which is already paid`)
    }
  })

/** Payments already made stay, so that a backup still has them. */
export const deleteRecurring = (db: CloverDatabase, id: string) => remove(db, 'recurring', id)
