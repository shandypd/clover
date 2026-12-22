import type { PaymentDraft, RecurringDraft } from './data/repository.ts'
import { money } from './domain/money.ts'
import {
  SELF,
  emptyRecordSet,
  paymentSchema,
  recurringSchema,
  settingsSchema,
  SETTINGS_ID,
  type Payment,
  type RecordSet,
  type Recurring,
  type Settings,
} from './domain/records.ts'

/** A yearly payment, added in December 2026. */
export const carTax: RecurringDraft = {
  name: 'Example car tax',
  startDate: '2026-12-01',
  firstDue: '2027-05-15',
  amount: money(6_000_000),
  everyMonths: 12,
  changes: [],
  endDate: null,
  buffer: null,
}

/** Needs the id of a saved bill, such as `carTax`. */
export const carTaxPaid = (billId: string): PaymentDraft => ({
  date: '2026-12-10',
  amount: money(6_000_000),
  billId,
  due: '2027-05-15',
  months: 12,
  setsPrice: false,
  note: 'Example car tax',
})

/** The fields every stored record has, and those of one deleted since. */
export const stored = { ownerId: SELF, createdAt: 1, updatedAt: 1, deletedAt: null }
export const deleted = { updatedAt: 2, deletedAt: 2 }

// Stored records, checked the way saving does.
export const bill = (id: string, overrides: Partial<Recurring> = {}): Recurring =>
  recurringSchema.parse({ ...stored, id, ...carTax, ...overrides })
export const payment = (id: string, overrides: Partial<Payment> = {}): Payment =>
  paymentSchema.parse({ ...stored, id, ...carTaxPaid('carTax'), ...overrides })

/** Settings with a default buffer, in percent. */
export const settings = (buffer: number, overrides: Partial<Settings> = {}): Settings =>
  settingsSchema.parse({ ...stored, id: SETTINGS_ID, buffer, ...overrides })

export const records = (some: Partial<RecordSet>): RecordSet => ({ ...emptyRecordSet(), ...some })
