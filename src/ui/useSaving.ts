import { useState } from 'react'
import { explain } from './formInput.ts'

/**
 * Runs a save or a delete, closing the dialog when it worked and showing why when it did not. One
 * that returns false saved nothing yet, as it first has to ask something, so the dialog stays.
 */
export function useSaving(onClose: () => void) {
  const [errors, setErrors] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  async function attempt(action: () => Promise<unknown>) {
    setBusy(true)
    try {
      if ((await action()) !== false) return onClose()
      setErrors([])
      setBusy(false)
    } catch (error) {
      setErrors(explain(error))
      setBusy(false)
    }
  }
  return { errors, busy, attempt }
}
