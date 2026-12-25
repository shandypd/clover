import {
  corrected,
  coverings,
  editBill,
  newBill,
  paid,
  unpaid,
  withMissedLeft,
  type BillDraft,
} from './domain/changes.ts'
import { comingAt, comingOf, filled, missedDues, setAside, type Books } from './domain/dues.ts'
import { money } from './domain/money.ts'
import {
  SELF,
  SETTINGS_ID,
  billSchema,
  dueDateSchema,
  dueId,
  paymentSchema,
  settingsSchema,
  type Bill,
  type DueDate,
  type Payment,
  type RecordSet,
  type Settings,
} from './domain/records.ts'

/** A yearly payment, as typed in its form. */
export const carTax: BillDraft = {
  name: 'Example car tax',
  due: '2027-05-15',
  amount: money(6_000_000),
  everyMonths: 12,
  endDate: null,
  buffer: null,
}

/** The fields every stored record has, and those of one deleted since. */
export const stored = { ownerId: SELF, createdAt: 1, updatedAt: 1, deletedAt: null }
export const deleted = { updatedAt: 2, deletedAt: 2 }

// Stored records, checked the way saving does.
export function bill(id: string, overrides: Partial<Bill> = {}): Bill {
  const { name, amount, everyMonths, endDate, buffer } = carTax
  const fields = { name, amount, everyMonths, endDate, buffer, dayOfMonth: 15 }
  return billSchema.parse({ ...stored, id, ...fields, ...overrides })
}

export const dueDate = (billId: string, number = 0, overrides: Partial<DueDate> = {}): DueDate =>
  dueDateSchema.parse({
    ...{ ...stored, id: dueId(billId, number), billId, number },
    ...{ due: '2027-05-15', amount: money(6_000_000), everyMonths: 12 },
    ...{ savingFrom: '2026-12-01', askedBefore: money(0) },
    ...overrides,
  })

export const payment = (id: string, overrides: Partial<Payment> = {}): Payment =>
  paymentSchema.parse({
    ...{ ...stored, id, date: '2026-12-10', amount: money(6_000_000), billId: 'carTax' },
    paidTo: [{ dueId: dueId('carTax', 0), amount: money(6_000_000) }],
    ...{ towardsMissed: false, replaced: null, note: 'Example car tax' },
    ...overrides,
  })

/** Settings with a default buffer, in percent. */
export const settings = (buffer: number, overrides: Partial<Settings> = {}): Settings =>
  settingsSchema.parse({ ...stored, id: SETTINGS_ID, buffer, ...overrides })

export const records = (some: Partial<RecordSet>): RecordSet => ({
  ...{ bills: [], dues: [], payments: [], settings: [] },
  ...some,
})

/** What was typed for a payment. */
export interface Paid {
  readonly amount?: number
  readonly months?: number
  readonly setsPrice?: boolean
  readonly clears?: boolean
}

/** The life of one bill, played day by day with the changes that the app makes. */
export class BillLife {
  books: Books
  private made = 0

  constructor(draft: Partial<BillDraft>, today: string, lastPaid: string | null = null) {
    const before = lastPaid ? { stored: this.record(lastPaid), date: lastPaid } : null
    this.books = newBill({ ...stored, id: 'bill' }, { ...carTax, ...draft }, before, today)
  }

  private record(day: string) {
    this.made += 1
    return { ...stored, id: `paid ${this.made}`, createdAt: Date.parse(day) + this.made }
  }

  /** With the due dates that show on a day. */
  on = (today: string) => filled(this.books, today)

  /** Pays what was missed, or else what is due next. All that is left, unless told otherwise. */
  pay(today: string, some: Paid = {}): string {
    const books = this.on(today)
    const missed = missedDues(books, today)
    const next = coverings(books, comingAt(books, today))
    const months = missed.length > 0 ? null : (some.months ?? next[0]?.months ?? 0)
    const usual = next.find((one) => one.months === months)?.usual.amount
    const amount = money(some.amount ?? usual ?? this.left(today))
    const record = this.record(today)
    this.books = paid(books, record, { ...some, date: today, amount, months }, today)
    return record.id
  }

  correct(today: string, id: string, some: Paid & { readonly date?: string }) {
    const saved = this.books.payments.find((one) => one.id === id)
    if (!saved) throw new Error(`${id} is not there`)
    const { amount = saved.amount.amount, date = saved.date, ...rest } = some
    this.books = corrected(this.on(today), id, { ...rest, date, amount: money(amount) }, today)
  }

  delete(today: string, id: string) {
    this.books = unpaid(this.on(today), id, today)
  }

  /** Saves its form with some of it changed. */
  edit(today: string, some: Partial<BillDraft>) {
    const books = this.on(today)
    const coming = comingOf(books, today)
    if (!coming) throw new Error('Nothing is coming')
    const { name, endDate, buffer } = books.bill
    const { due, amount, everyMonths } = coming
    const draft = { name, endDate, buffer, due, amount, everyMonths, ...some }
    this.books = editBill(books, draft, today)
  }

  correctLeft(today: string, left: number) {
    this.books = withMissedLeft(this.on(today), money(left), today)
  }

  records(): RecordSet {
    const { bill: one, dues, payments } = this.books
    return records({ bills: [one], dues: [...dues], payments: [...payments] })
  }

  plan = (today: string) => setAside(this.records(), today)

  /** What to set aside this month, and the target. */
  figures(today: string): [number, number] {
    const { monthly, shouldHave } = this.plan(today)
    return [monthly.amount, shouldHave.amount]
  }

  /** What is left of what was missed. */
  left = (today: string) =>
    this.plan(today)
      .dues.filter(({ overdue }) => overdue)
      .reduce((sum, { left }) => sum + left.amount, 0)

  /** The unpaid due dates, with what is left of each. */
  dues = (today: string) => this.plan(today).dues.map(({ due, left }) => [due, left.amount])
}
