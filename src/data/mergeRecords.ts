import type { Table } from 'dexie'
import { incomingWins, type Mergeable } from '../domain/merge.ts'
import { TABLE_NAMES, type RecordSet, type TableName } from '../domain/records.ts'
import type { CloverDatabase } from './db.ts'

export interface MergeResult {
  added: number
  updated: number
  unchanged: number
  /** In the file, but deleted here since, and still deleted. Counted in `unchanged` too. */
  stillDeleted: number
}

type Outcome = 'added' | 'updated' | 'unchanged'

/** A due date counts as its bill, which is what the user knows. One only added changes nothing of it. */
function entryOf(name: TableName, record: Mergeable, outcome: Outcome) {
  if (name !== 'dues') return { entry: record.id, outcome }
  const { billId } = record as RecordSet['dues'][number]
  return { entry: billId, outcome: outcome === 'updated' ? outcome : ('unchanged' as const) }
}

/** Merges records into this browser. Call it in a transaction on all record tables. */
export async function mergeRecords(db: CloverDatabase, incoming: RecordSet): Promise<MergeResult> {
  const outcomes = new Map<string, Outcome>()
  let stillDeleted = 0
  for (const name of TABLE_NAMES) {
    const records: readonly Mergeable[] = incoming[name]
    const table: Table<Mergeable, string> = db.table(name)
    const current = await table.bulkGet(records.map((record) => record.id))
    const winners = records.filter((record, index) => {
      const local = current[index]
      const wins = !local || incomingWins(local, record)
      const { entry, outcome } = entryOf(
        name,
        record,
        !local ? 'added' : wins ? 'updated' : 'unchanged',
      )
      if (outcome !== 'unchanged' || !outcomes.has(entry)) {
        // A new bill stays new, whatever its due dates are.
        if (outcomes.get(entry) !== 'added') outcomes.set(entry, outcome)
      }
      if (!wins && record.deletedAt === null && local.deletedAt !== null) stillDeleted += 1
      return wins
    })
    await table.bulkPut(winners)
  }
  const count = (which: Outcome) => [...outcomes.values()].filter((one) => one === which).length
  return {
    ...{ added: count('added'), updated: count('updated'), unchanged: count('unchanged') },
    stillDeleted,
  }
}
