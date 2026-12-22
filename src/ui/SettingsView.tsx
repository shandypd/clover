import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db } from '../data/db.ts'
import { defaultBuffer } from '../domain/buffer.ts'
import type { Settings } from '../domain/records.ts'
import { BackupView } from './BackupView.tsx'
import { BufferForm } from './BufferForm.tsx'
import { percentText } from './format.ts'
import { ListText } from './ListText.tsx'

/** What is rarely needed: the default buffer, and backups. */
export function SettingsView({ today }: { today: string }) {
  /** The settings as they were when the form opened, so that it cannot overwrite a later change. */
  const [open, setOpen] = useState<{ settings: Settings | undefined } | null>(null)
  const settings = useLiveQuery(() => db.settings.toArray())
  return (
    <>
      {settings && (
        <section className="settings">
          <button type="button" className="row" onClick={() => setOpen({ settings: settings[0] })}>
            <ListText name="Default buffer" detail="In case bills go up" />
            <span className="amount">{percentText(defaultBuffer(settings))}</span>
          </button>
        </section>
      )}
      <BackupView today={today} />
      {open && <BufferForm settings={open.settings} onClose={() => setOpen(null)} />}
    </>
  )
}
