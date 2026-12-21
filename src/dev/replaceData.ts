import { z } from 'zod'
import { CloverDatabase } from '../data/db.ts'
import { mergeRecords } from '../data/mergeRecords.ts'
import { recordSetFields, type RecordSet } from '../domain/records.ts'

/**
 * Both delete the whole database instead of emptying it, so that they also work when it is in the
 * format of another branch and cannot be opened. Reload the page afterwards.
 */

/** Replaces everything stored with these records, checked and merged as an import does. */
export async function replaceData(db: CloverDatabase, records: RecordSet): Promise<void> {
  const checked = z.strictObject(recordSetFields).parse(records)
  await db.delete()
  const empty = new CloverDatabase(db.name)
  try {
    await empty.transaction('rw', empty.recordTables, () => mergeRecords(empty, checked))
  } finally {
    empty.close()
  }
}

/** Leaves the app as on its first start. */
export async function eraseEverything(db: CloverDatabase): Promise<void> {
  await db.delete()
  localStorage.clear()
}
