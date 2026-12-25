import { z } from 'zod'
import { TABLE_NAMES, recordSetFields, type RecordSet, type TableName } from '../domain/records.ts'
import { paidTooMuch } from '../domain/missed.ts'
import { mergeProblems, ruleProblems, showDate } from '../domain/rules.ts'
import { isoDay } from '../domain/period.ts'
import { readRecords, type CloverDatabase } from './db.ts'
import { BackupError, decryptText, encryptText, newerError } from './encryption.ts'
import { mergeRecords, type MergeResult } from './mergeRecords.ts'

/** The version of what a backup holds, so that a later app can tell which one wrote it. */
const VERSION = 1

/**
 * A dev app is for testing, so what it holds is made up and must never end up among real entries. The
 * real app's backups carry no mark, and a dev app opens both.
 */
export type AppKind = 'real' | 'dev'

const contentsSchema = z.strictObject({
  version: z.literal(VERSION),
  madeBy: z.literal('dev').optional(),
  exportedAt: z.number().int(),
  ...recordSetFields,
})

/** What the text holds, or nothing when it is not JSON. */
function readJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const fromDevSchema = z.looseObject({ madeBy: z.literal('dev') })
const newerSchema = z.looseObject({ version: z.number().int().gt(VERSION) })

/** A record twice in one file would leave open which of the two is right. */
const hasTwice = (records: readonly { id: string }[]) =>
  new Set(records.map(({ id }) => id)).size < records.length

export interface ImportResult extends MergeResult {
  /** What to correct, which saving would have refused. See ruleProblems and mergeProblems. */
  readonly toCheck: readonly string[]
}

const isReadable = (name: TableName, record: unknown) => {
  const schema: z.ZodType = recordSetFields[name].element
  return schema.safeParse(record).success
}

/** The stored records the app can read, and the ids of the others, which would stop the checks. */
function sortOut(records: RecordSet) {
  const readable = Object.fromEntries(
    TABLE_NAMES.map((name) => [name, records[name].filter((record) => isReadable(name, record))]),
  ) as unknown as RecordSet
  const unreadable = new Set(
    TABLE_NAMES.flatMap((name) =>
      records[name].filter((record) => !isReadable(name, record)).map(({ id }) => id),
    ),
  )
  return { readable, unreadable }
}

export interface Backup {
  readonly file: string
  /** Entries the app cannot read, in words. They are not in the file, so the user must know. */
  readonly leftOut: readonly string[]
}

/** Names a record that cannot be read, from whatever it still holds. */
function nameOf(record: unknown): string {
  const fields = z.record(z.string(), z.unknown()).catch({}).parse(record)
  const text = (key: string) => (typeof fields[key] === 'string' ? fields[key].trim() : '')
  const name = text('name') || text('note')
  return [name || 'An entry without a name', showDate(text('date'))].filter(Boolean).join(', ')
}

/**
 * Everything stored, encrypted. Each record is checked on the way out too, so that the file can be
 * restored. One that cannot be read is left out and named, rather than stopping the whole backup.
 */
export async function exportBackup(
  db: CloverDatabase,
  password: string,
  app: AppKind,
): Promise<Backup> {
  const leftOut: string[] = []
  const contents = await db.transaction('r', db.recordTables, async () => {
    const records: Record<string, unknown> = { version: VERSION, exportedAt: Date.now() }
    if (app === 'dev') records['madeBy'] = 'dev'
    for (const name of TABLE_NAMES) {
      const stored: unknown[] = await db.table(name).toArray()
      records[name] = stored.filter((record) => isReadable(name, record))
      leftOut.push(...stored.filter((record) => !isReadable(name, record)).map(nameOf))
    }
    return records
  })
  const file = await encryptText(JSON.stringify(contentsSchema.parse(contents)), password)
  return { file, leftOut }
}

/** Merges a backup into this device. Nothing changes unless the whole file is valid. */
export async function importBackup(
  db: CloverDatabase,
  file: string,
  password: string,
  app: AppKind,
): Promise<ImportResult> {
  const contents = readJson(await decryptText(file, password))
  if (app === 'real' && fromDevSchema.safeParse(contents).success) {
    throw new BackupError('This backup is from a test app. Nothing was imported.')
  }
  if (newerSchema.safeParse(contents).success) {
    throw newerError()
  }
  const parsed = contentsSchema.safeParse(contents)
  if (!parsed.success || TABLE_NAMES.some((name) => hasTwice(parsed.data[name]))) {
    throw new BackupError('This backup contains data the app cannot read.')
  }
  return db.transaction('rw', db.recordTables, async () => {
    const before = sortOut(await readRecords(db)).readable
    const result = await mergeRecords(db, parsed.data)
    const { readable, unreadable } = sortOut(await readRecords(db))
    const today = isoDay(new Date())
    const toCheck = [
      ...mergeProblems([before, parsed.data], readable),
      ...ruleProblems(readable, today, unreadable),
      ...paidTooMuch(readable),
    ]
    return { ...result, toCheck }
  })
}
