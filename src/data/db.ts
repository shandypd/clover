import { Dexie, type Table } from 'dexie'
import { TABLE_NAMES } from '../domain/records.ts'
import type { Bill, DueDate, Payment, RecordSet, Settings } from '../domain/records.ts'

export class CloverDatabase extends Dexie {
  bills!: Table<Bill, string>
  dues!: Table<DueDate, string>
  payments!: Table<Payment, string>
  settings!: Table<Settings, string>

  constructor(name = 'clover') {
    super(name)
    // Phones hold data in this version, so never edit it. A change adds a version below it, with an
    // upgrade. See the data rules in AGENTS.md.
    this.version(1).stores({
      bills: 'id',
      dues: 'id, billId',
      payments: 'id, billId',
      settings: 'id',
    })
  }

  /** The tables that hold records, in the order of TABLE_NAMES. */
  get recordTables() {
    return TABLE_NAMES.map((name) => this.table(name))
  }
}

/** Every stored record, deleted ones too. */
export const readRecords = async (db: CloverDatabase): Promise<RecordSet> => ({
  bills: await db.bills.toArray(),
  dues: await db.dues.toArray(),
  payments: await db.payments.toArray(),
  settings: await db.settings.toArray(),
})

export const db = new CloverDatabase()
