import type { Table } from 'dexie'
import type { z } from 'zod'
import {
  corrected,
  editBill,
  newBill,
  paid,
  unpaid,
  withMissedLeft,
  type BillDraft,
  type Correction,
  type NewPayment,
  type Stored,
} from '../domain/changes.ts'
import {
  booksOf,
  comingAt,
  comingOf,
  filled,
  leftOf,
  missedDues,
  paidOf,
  sumOf,
} from '../domain/dues.ts'
import type { Books } from '../domain/dues.ts'
import { sameContent } from '../domain/merge.ts'
import type { Money } from '../domain/money.ts'
import { isoDay } from '../domain/period.ts'
import {
  SELF,
  SETTINGS_ID,
  billDraftSchema,
  billSchema,
  dueDateSchema,
  paymentSchema,
  settingsSchema,
  type Settings,
} from '../domain/records.ts'
import { isFuture } from '../domain/rules.ts'
import type { CloverDatabase } from './db.ts'

const today = () => isoDay(new Date())

/** Always later than the previous edit, even if the device clock was moved back. */
const nextEditTime = (previous?: { updatedAt: number }) =>
  Math.max(Date.now(), (previous?.updatedAt ?? -1) + 1)

/** The fields of a new record. */
function newRecord(id: string = crypto.randomUUID()): Stored {
  const now = nextEditTime()
  return { id, ownerId: SELF, createdAt: now, updatedAt: now, deletedAt: null }
}

/** Throws for a day after today, unless the record already had it, so it can still be corrected. */
function refuseFuture(day: string, before: string | null, label: string) {
  if (day !== before && isFuture(day, today())) {
    throw new Error(`${label} cannot be in the future`)
  }
}

const changedError = () =>
  new Error('This was changed elsewhere, so not saved. Close and open it again.')

/** Throws unless a record is still there, and as it was when the form was filled from it. */
function refuseStale(existing: Stored | undefined, seen: number | undefined) {
  if (!existing || existing.deletedAt !== null) throw new Error('This entry was deleted')
  if (seen !== undefined && seen !== existing.updatedAt) throw changedError()
}

/**
 * Stores a record that differs from the one stored. An untouched one keeps its edit time. Otherwise it
 * would beat a real edit in a backup from another device.
 */
async function put<T extends Stored>(
  table: Table<T, string>,
  schema: z.ZodType<T>,
  record: T,
  existing: T | undefined,
) {
  const checked = schema.parse(record)
  if (existing && sameContent(checked, existing)) return
  await table.put(existing ? { ...checked, updatedAt: nextEditTime(existing) } : checked)
}

/** Everything of one bill, also when that is deleted, since its payments can still be corrected. */
async function readBooks(db: CloverDatabase, billId: string): Promise<Books> {
  const bill = await db.bills.get(billId)
  if (!bill) throw new Error('This bill is not on this device')
  const dues = await db.dues.where({ billId }).toArray()
  const payments = await db.payments.where({ billId }).toArray()
  return booksOf({ bills: [bill], dues, payments, settings: [] }, bill, today())
}

/**
 * Stores what a change made different, all or nothing. The due dates worked out up to the one that is
 * coming are stored with it, as the bill may be another one the next time.
 */
async function store(db: CloverDatabase, before: Books | null, changed: Books) {
  if (before && sameContent(before, changed)) return
  const after = filled(changed, today())
  const { bill, dues, payments } = after
  await put(db.bills, billSchema, bill, before?.bill)
  for (const payment of payments) {
    const existing = before?.payments.find(({ id }) => id === payment.id)
    await put(db.payments, paymentSchema, payment, existing)
  }
  const now = nextEditTime()
  // Those of a new price must win over the same ones that another device worked out before it.
  const isNewPrice = !!before && !sameContent({ ...before.bill, name: '' }, { ...bill, name: '' })
  const coming = comingAt(after, today())
  for (const [index, one] of dues.entries()) {
    const wasThere = before?.dues.find(({ id }) => id === one.id)
    const isNeeded = index <= coming || paidOf(payments, one.id) > 0
    const existing = await db.dues.get(one.id)
    if (!existing && !isNeeded) continue
    const isEdited = wasThere ? !sameContent(one, wasThere) : isNewPrice
    const record = !existing && isEdited ? { ...one, updatedAt: now } : one
    await put(db.dues, dueDateSchema, record, existing)
  }
}

/** Changes one bill, with its due dates and payments. `check` throws to refuse. */
const change = (
  db: CloverDatabase,
  billId: string,
  make: (books: Books) => Books | Promise<Books>,
) =>
  db.transaction('rw', db.recordTables, async () => {
    const before = await readBooks(db, billId)
    await store(db, before, await make(before))
  })

/** Marks the record as deleted, so that importing a backup carries the deletion to other devices. */
async function markDeleted<T extends Stored>(table: Table<T, string>, id: string) {
  const record = await table.get(id)
  if (!record || record.deletedAt !== null) return
  const time = nextEditTime(record)
  await table.put({ ...record, updatedAt: time, deletedAt: time })
}

/** A new bill, with its last payment when it was paid before. Gives its id. */
export async function addBill(
  db: CloverDatabase,
  draft: BillDraft,
  lastPaid: string | null = null,
): Promise<string> {
  if (lastPaid) refuseFuture(lastPaid, null, 'Last paid')
  const stored = newRecord()
  const before = lastPaid ? { stored: newRecord(), date: lastPaid } : null
  const books = newBill(stored, billDraftSchema.parse(draft), before, today())
  await db.transaction('rw', db.recordTables, () => store(db, null, books))
  return stored.id
}

/** What a form for a bill was filled from: its edit time, and the next due date. */
export interface SeenBill {
  readonly updatedAt: number
  readonly due: string | undefined
}

/** Pass what the form was filled from, so that it cannot overwrite a change made since. */
export const saveBill = (db: CloverDatabase, id: string, draft: BillDraft, seen?: SeenBill) =>
  change(db, id, (books) => {
    refuseStale(books.bill, seen?.updatedAt)
    if (seen && seen.due !== comingOf(books, today())?.due) throw changedError()
    return editBill(books, billDraftSchema.parse(draft), today())
  })

/** Payments already made stay, so that a backup still has them. */
export const deleteBill = (db: CloverDatabase, id: string) =>
  db.transaction('rw', db.bills, () => markDeleted(db.bills, id))

/** What a form to pay showed: the first due date to pay, and what was left. */
export interface SeenToPay {
  readonly dueId: string
  readonly left: Money
}

function refuseOldLeft(books: Books, ofMissed: boolean, seen: SeenToPay) {
  if (books.bill.deletedAt !== null) throw new Error('This bill was deleted')
  const missed = missedDues(books, today())
  const coming = comingOf(books, today())
  const open = ofMissed ? missed : coming ? [coming] : []
  const left = sumOf(open, (one) => leftOf(one, books.payments))
  // What was missed is paid first.
  const isOther = ofMissed !== missed.length > 0
  if (isOther || open[0]?.id !== seen.dueId || left !== seen.left.amount) throw changedError()
}

/** Pays what was missed, or else what is due next. Gives the id of the payment. */
export async function pay(
  db: CloverDatabase,
  billId: string,
  draft: NewPayment,
  seen: SeenToPay,
): Promise<string> {
  refuseFuture(draft.date, null, 'The date')
  const stored = newRecord()
  await change(db, billId, (books) => {
    refuseOldLeft(books, draft.months === null, seen)
    return paid(books, stored, draft, today())
  })
  return stored.id
}

/** Runs with the bill of a payment, which may be deleted. */
async function billOf(db: CloverDatabase, id: string): Promise<string> {
  const payment = await db.payments.get(id)
  if (!payment || payment.deletedAt !== null) throw new Error('This entry was deleted')
  return payment.billId
}

export const correctPayment = (db: CloverDatabase, id: string, draft: Correction, seen?: number) =>
  db.transaction('rw', db.recordTables, async () =>
    change(db, await billOf(db, id), (books) => {
      const payment = books.payments.find((one) => one.id === id)
      refuseStale(payment, seen)
      refuseFuture(draft.date, payment?.date ?? null, 'The date')
      return corrected(books, id, draft, today())
    }),
  )

/** What it paid is owed again. */
export const deletePayment = (db: CloverDatabase, id: string) =>
  db.transaction('rw', db.recordTables, async () => {
    await change(db, await billOf(db, id), (books) => unpaid(books, id, today()))
    await markDeleted(db.payments, id)
  })

/** Corrects what is left of what was missed, such as for a penalty. */
export const correctMissedLeft = (
  db: CloverDatabase,
  billId: string,
  left: Money,
  seen: SeenToPay,
) =>
  change(db, billId, (books) => {
    refuseOldLeft(books, true, seen)
    return withMissedLeft(books, left, today())
  })

/** What is set for the whole app. `seen` is its edit time when the form was filled, if it was stored. */
export const saveSettings = (
  db: CloverDatabase,
  draft: Pick<Settings, 'buffer'>,
  seen: number | undefined,
) =>
  db.transaction('rw', db.settings, async () => {
    const table = db.table<Settings, string>('settings')
    const existing = await table.get(SETTINGS_ID)
    if (seen !== existing?.updatedAt) throw changedError()
    const record = { ...(existing ?? newRecord(SETTINGS_ID)), ...draft, id: SETTINGS_ID } as const
    await put(table, settingsSchema, record, existing)
  })
