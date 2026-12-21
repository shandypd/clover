import type { Table } from 'dexie'
import { incomingWins, type Mergeable } from '../domain/merge.ts'
import { TABLE_NAMES, type RecordSet } from '../domain/records.ts'
import type { CloverDatabase } from './db.ts'

export interface MergeResult {
  added: number
  updated: number
  unchanged: number
  /** In the file, but deleted here since, and still deleted. Counted in `unchanged` too. */
  stillDeleted: number
}

/** Merges records into this browser. Call it in a transaction on all record tables. */
export async function mergeRecords(db: CloverDatabase, incoming: RecordSet): Promise<MergeResult> {
  const result: MergeResult = { added: 0, updated: 0, unchanged: 0, stillDeleted: 0 }
  for (const name of TABLE_NAMES) {
    const records: readonly Mergeable[] = incoming[name]
    const table: Table<Mergeable, string> = db.table(name)
    const current = await table.bulkGet(records.map((record) => record.id))
    const winners = records.filter((record, index) => {
      const local = current[index]
      const wins = !local || incomingWins(local, record)
      result[!local ? 'added' : wins ? 'updated' : 'unchanged'] += 1
      if (!wins && record.deletedAt === null && local.deletedAt !== null) result.stillDeleted += 1
      return wins
    })
    await table.bulkPut(winners)
  }
  return result
}
