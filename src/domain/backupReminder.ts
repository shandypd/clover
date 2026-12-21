import { TABLE_NAMES, type RecordSet } from './records.ts'
import { isoDay } from './period.ts'

/** A backup older than this many days is due again. */
export const BACKUP_DAYS = 30

export type BackupDue = 'never' | 'old' | null

/**
 * Whether to remind the user to export a backup, the only other copy of the data. `last` is the
 * time of the last export here, and `today` the day on this device.
 */
export function backupDue(last: string | null, records: RecordSet, today: string): BackupDue {
  // Any kind counts: a payment outlives a deleted bill.
  const live = TABLE_NAMES.some((name) => records[name].some((record) => record.deletedAt === null))
  if (!live) return null
  const time = new Date(last ?? '')
  if (Number.isNaN(time.getTime())) return 'never'
  const days = (Date.parse(today) - Date.parse(isoDay(time))) / 86_400_000
  return days > BACKUP_DAYS ? 'old' : null
}
