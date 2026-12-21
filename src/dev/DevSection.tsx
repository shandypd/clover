import { FlaskConical, RefreshCw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { db } from '../data/db.ts'
import { explain } from '../ui/formInput.ts'
import { eraseEverything, replaceData } from './replaceData.ts'
import { sampleData, type SampleSize } from './sampleData.ts'
import { updateNow } from './update.ts'

/** Which build this is, filled in by dev-app/identity.ts. */
declare const __DEV_BUILD__: { branch: string; commit: string; builtAt: string }

type Message = { kind: 'success' | 'errors'; text: string } | null

/** Starts again on the first page. The browser would otherwise keep the one that is open. */
function openAgain() {
  window.history.replaceState(null, '')
  window.location.reload()
}

/**
 * Tools for testing. They use nothing that reads what is stored, so that they still work when it
 * cannot be opened or breaks a page.
 */
export function DevSection({ today }: { today: string }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<Message>(null)

  async function run(action: () => Promise<Message>) {
    setBusy(true)
    setMessage(null)
    try {
      setMessage(await action())
    } catch (error) {
      setMessage({ kind: 'errors', text: explain(error).join(' ') })
    }
    setBusy(false)
  }

  const update = () =>
    run(async () => {
      const result = await updateNow()
      if (result === 'newest') return { kind: 'success', text: 'This is the newest version.' }
      if (result === 'reloading') return null
      return { kind: 'errors', text: 'No connection. Try again once you are online.' }
    })

  const load = (size: SampleSize) => {
    if (!window.confirm('Replace everything in this app with sample data?')) return
    void run(async () => {
      await replaceData(db, sampleData(size, today))
      openAgain()
      return null
    })
  }

  const erase = () => {
    if (!window.confirm('Erase everything in this app? It cannot be brought back.')) return
    void run(async () => {
      await eraseEverything(db)
      openAgain()
      return null
    })
  }

  const built = new Date(__DEV_BUILD__.builtAt)
  return (
    <form aria-labelledby="developer-title">
      <h2 id="developer-title">Developer</h2>
      <dl className="facts">
        <div>
          <dt>Branch</dt>
          <dd>{__DEV_BUILD__.branch}</dd>
        </div>
        <div>
          <dt>Commit</dt>
          <dd>{__DEV_BUILD__.commit}</dd>
        </div>
        <div>
          <dt>Built</dt>
          <dd>{built.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</dd>
        </div>
      </dl>
      <button type="button" className="tonal" disabled={busy} onClick={() => void update()}>
        <RefreshCw size={18} aria-hidden="true" />
        Update now
      </button>
      {message && (
        <p className={message.kind} role={message.kind === 'errors' ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}
      <p className="intro">
        Sample data replaces everything in this app. Typical is about half a year, and Heavy five
        years.
      </p>
      <div className="pair">
        <button type="button" disabled={busy} onClick={() => load('typical')}>
          <FlaskConical size={18} aria-hidden="true" />
          Typical
        </button>
        <button type="button" disabled={busy} onClick={() => load('heavy')}>
          <FlaskConical size={18} aria-hidden="true" />
          Heavy
        </button>
      </div>
      <button type="button" className="danger" disabled={busy} onClick={erase}>
        <Trash2 size={18} aria-hidden="true" />
        Erase everything
      </button>
    </form>
  )
}
