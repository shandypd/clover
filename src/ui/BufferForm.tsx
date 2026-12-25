import { type FormEvent } from 'react'
import { db } from '../data/db.ts'
import { saveSettings } from '../data/repository.ts'
import type { Settings } from '../domain/records.ts'
import { Errors } from './fields.tsx'
import { readPercent } from './formInput.ts'
import { DialogActions, Modal } from './Modal.tsx'
import { PercentField } from './recurringFields.tsx'
import { useSaving } from './useSaving.ts'

/** Sets the buffer of every bill without its own. */
export function BufferForm(props: {
  /** Undefined until something was set. */
  settings: Settings | undefined
  onClose: () => void
}) {
  const { settings, onClose } = props
  const { errors, busy, attempt, forget } = useSaving(onClose)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void attempt(async () => {
      await saveSettings(db, { buffer: readPercent(form, 'buffer') ?? 0 }, settings?.updatedAt)
    })
  }

  return (
    <Modal labelledBy="buffer-title" onClose={onClose}>
      <h2 id="buffer-title">Default buffer</h2>
      <form onSubmit={submit} onChange={forget} autoComplete="off" aria-labelledby="buffer-title">
        <p>Set aside a bit more than each bill costs, in case it goes up.</p>
        <PercentField
          label="Percent on top of each price"
          name="buffer"
          hint="For every bill without its own. Leave empty for none."
          focused
          start={settings?.buffer ? String(settings.buffer) : ''}
        />
        <Errors errors={errors} />
        <DialogActions busy={busy} onDelete={null} onClose={onClose} />
      </form>
    </Modal>
  )
}
