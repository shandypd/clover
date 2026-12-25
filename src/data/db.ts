import { Dexie, type EntityTable } from 'dexie'
import { TABLE_NAMES } from '../domain/records.ts'
import type { Payment, RecordSet, Recurring, Settings } from '../domain/records.ts'

export class CloverDatabase extends Dexie {
  recurring!: EntityTable<Recurring, 'id'>
  payments!: EntityTable<Payment, 'id'>
  settings!: EntityTable<Settings, 'id'>

  constructor(name = 'clover') {
    super(name)
    // Phones hold data in this version, so never edit it. A change adds a version below it, with an
    // upgrade. See the data rules in AGENTS.md.
    this.version(1).stores({
      recurring: 'id',
      payments: 'id, date',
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
  recurring: await db.recurring.toArray(),
  payments: await db.payments.toArray(),
  settings: await db.settings.toArray(),
})

export const db = new CloverDatabase()
