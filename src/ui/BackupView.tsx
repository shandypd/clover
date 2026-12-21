import { Download, Upload } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { exportBackup, importBackup } from '../data/backup.ts'
import { db } from '../data/db.ts'
import { APP_KIND } from '../dev/devApp.ts'
import { BACKUP_DAYS } from '../domain/backupReminder.ts'
import { showDate } from '../domain/rules.ts'
import { isoDay } from '../domain/period.ts'
import { Hero } from './Hero.tsx'
import { PageTitle } from './PageHead.tsx'
import { explain } from './formInput.ts'
import {
  answerAboutBackup,
  askAboutBackup,
  useAskingAboutBackup,
  useBackupDue,
  useLastBackup,
} from './useBackupDue.ts'

const MIN_PASSWORD = 12

type Message = {
  kind: 'ok' | 'error'
  text: string
  /** Entries to look at, and what is wrong with them. */
  list?: { title: string; lines: readonly string[] }
} | null

/** Entries to look at that are listed. The rest are only counted. */
const CHECKS_SHOWN = 5

function download(contents: string) {
  const url = URL.createObjectURL(new Blob([contents], { type: 'application/octet-stream' }))
  const link = document.createElement('a')
  const now = new Date()
  const part = (value: number) => String(value).padStart(2, '0')
  const day = `${now.getFullYear()}-${part(now.getMonth() + 1)}-${part(now.getDate())}`
  link.href = url
  const app = APP_KIND === 'dev' ? 'clover-dev' : 'clover'
  link.download = `${app}-${day}-${part(now.getHours())}${part(now.getMinutes())}.cloverbackup`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Whether the browser may clear the data when storage runs low. False until it has answered. */
function useMayBeCleared(): boolean {
  const [mayBe, setMayBe] = useState(false)
  useEffect(() => {
    // Asks again, as the answer can change once the app is on the home screen.
    void navigator.storage?.persist?.().then((kept) => setMayBe(!kept))
  }, [])
  return mayBe
}

export function BackupView({ today }: { today: string }) {
  const last = useLastBackup()
  const due = useBackupDue(today)
  const mayBeCleared = useMayBeCleared()
  const [message, setMessage] = useState<Message>(null)
  const [busy, setBusy] = useState(false)
  const asking = useAskingAboutBackup()

  async function run(form: HTMLFormElement, action: (data: FormData) => Promise<Message>) {
    setBusy(true)
    setMessage(null)
    try {
      const done = await action(new FormData(form))
      form.reset()
      setMessage(done)
    } catch (error) {
      setMessage({ kind: 'error', text: explain(error).join(' ') })
    }
    setBusy(false)
  }

  // The forms are long, so what happened would be off the screen.
  const answer = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (message || asking) void answer.current?.scrollIntoView({ block: 'center' })
  }, [message, asking])

  const onExport = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void run(event.currentTarget, async (data) => {
      const password = data.get('password') as string
      if (password !== data.get('repeat')) throw new Error('The passwords do not match.')
      const { file, leftOut } = await exportBackup(db, password, APP_KIND)
      download(file)
      askAboutBackup()
      if (leftOut.length === 0) return null
      const title = 'Not in this backup, because the app cannot read them:'
      return { kind: 'error', text: 'Some entries are missing.', list: { title, lines: leftOut } }
    })
  }

  const onImport = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void run(event.currentTarget, async (data) => {
      const file = data.get('file') as File
      const password = data.get('password') as string
      const result = await importBackup(db, await file.text(), password, APP_KIND)
      const { added, updated, unchanged, stillDeleted, toCheck } = result
      const text = `Imported: ${added} added, ${updated} updated, ${unchanged} unchanged.${stillDeleted > 0 ? ` ${stillDeleted} were deleted on this phone and stay deleted.` : ''}`
      return { kind: 'ok', text, list: { title: 'Check these entries:', lines: toCheck } }
    })
  }

  return (
    <>
      <PageTitle title="Backup" />
      <Hero
        main={{
          label: 'Last backup from this phone',
          value: last ? showDate(isoDay(new Date(last))) : 'Never',
          note: last ? new Date(last).toLocaleTimeString('en-GB', { timeStyle: 'short' }) : null,
        }}
      />
      {due && (
        <p className="notice">
          {due === 'never'
            ? 'No backup yet. Export one now.'
            : `Your last backup is over ${BACKUP_DAYS} days old. Export a new one.`}
        </p>
      )}
      {mayBeCleared && (
        <p className="notice">
          Chrome may clear your data if storage runs low. Adding the app to your home screen can
          help.
        </p>
      )}
      <p className="intro">
        Your data lives only on this phone. Export a backup often and keep it somewhere safe.
      </p>
      <div ref={answer} />
      {message && (
        <p
          className={message.kind === 'ok' ? 'success' : 'errors'}
          role={message.kind === 'ok' ? 'status' : 'alert'}
        >
          {message.text}
        </p>
      )}
      {message?.list && message.list.lines.length > 0 && (
        <div className="notice" role="status">
          {message.list.title}
          <ul>
            {message.list.lines.slice(0, CHECKS_SHOWN).map((problem, index) => (
              <li key={index}>{problem}</li>
            ))}
          </ul>
          {message.list.lines.length > CHECKS_SHOWN &&
            `And ${message.list.lines.length - CHECKS_SHOWN} more.`}
        </div>
      )}

      {asking && (
        <div className="notice saved-question" role="status">
          <p>Is the new backup in your Downloads? Copy it somewhere safe, such as a cloud drive.</p>
          <button type="button" className="primary" onClick={() => answerAboutBackup(true)}>
            Yes, it is there
          </button>
          <button type="button" onClick={() => answerAboutBackup(false)}>
            No
          </button>
        </div>
      )}

      <form onSubmit={onExport} aria-labelledby="export-title">
        <h2 id="export-title">Export</h2>
        <p className="intro">Encrypted. Without the password, nobody can open it, not even you.</p>
        <label>
          <span>Password, {MIN_PASSWORD}+ characters</span>
          <input
            type="password"
            name="password"
            required
            minLength={MIN_PASSWORD}
            autoComplete="new-password"
          />
        </label>
        <label>
          <span>Repeat the password</span>
          <input type="password" name="repeat" required autoComplete="new-password" />
        </label>
        <button type="submit" className="primary" disabled={busy}>
          <Download size={18} aria-hidden="true" />
          Export backup
        </button>
      </form>

      <form onSubmit={onImport} aria-labelledby="import-title">
        <h2 id="import-title">Import</h2>
        <p className="intro">Merges with this phone. The newest edit wins.</p>
        <label>
          <span>Backup file</span>
          <input type="file" name="file" required />
        </label>
        <label>
          <span>Password</span>
          <input type="password" name="password" required autoComplete="off" />
        </label>
        <button type="submit" className="tonal" disabled={busy}>
          <Upload size={18} aria-hidden="true" />
          Import backup
        </button>
      </form>
    </>
  )
}
