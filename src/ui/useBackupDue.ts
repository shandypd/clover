import { useLiveQuery } from 'dexie-react-hooks'
import { useSyncExternalStore } from 'react'
import { db, readRecords } from '../data/db.ts'
import { backupDue, type BackupDue } from '../domain/backupReminder.ts'

/** The time of the last export here that the user saw. Kept on this phone only, not in backups. */
const KEY = 'clover:last-backup'

const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The time of an export the user has not yet confirmed. Kept, since the page may be left first. */
const ASKING = 'clover:backup-asking'

/** Null too when the browser blocks storage. Throwing here would blank the app. */
function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function change(action: () => void) {
  try {
    action()
  } catch {
    // The backup itself is made. Only the reminder stays.
  }
  for (const listener of listeners) listener()
}

/** A file was handed to the browser, which never says whether it was saved. */
export const askAboutBackup = () =>
  change(() => localStorage.setItem(ASKING, new Date().toISOString()))

/** Whether the user saw the file. Only then does it count. */
export const answerAboutBackup = (saved: boolean) =>
  change(() => {
    const made = localStorage.getItem(ASKING)
    if (saved && made) localStorage.setItem(KEY, made)
    localStorage.removeItem(ASKING)
  })

export const useAskingAboutBackup = () =>
  useSyncExternalStore(subscribe, () => read(ASKING)) !== null
export const useLastBackup = () => useSyncExternalStore(subscribe, () => read(KEY))

/**
 * Whether a backup is due. Nothing when the data cannot be read: the head of the page asks too, outside the
 * error boundary, and the page shown explains the problem.
 */
export function useBackupDue(today: string): BackupDue {
  const last = useLastBackup()
  const records = useLiveQuery(() => readRecords(db).catch(() => undefined))
  return records ? backupDue(last, records, today) : null
}
