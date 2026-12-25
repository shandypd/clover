import { useState, type FormEvent } from 'react'
import { db } from '../data/db.ts'
import { correctMissedLeft } from '../data/repository.ts'
import { leftOf, missedDues, sumOf, type Books } from '../domain/dues.ts'
import { formatDigits, money } from '../domain/money.ts'
import { AmountInput, Errors, Field } from './fields.tsx'
import { FormError, readAmount } from './formInput.ts'
import { DialogActions } from './Modal.tsx'
import { useSaving } from './useSaving.ts'

/** Corrects what is left of what was missed, such as for a penalty. For in a sheet, which names it. */
export function LeftForm(props: {
  /** The id of the title of the sheet. */
  titleId: string
  /** The bill, as it was when the sheet opened. */
  books: Books
  today: string
  /** Called once it is saved, just before the dialog closes. */
  onSaved: () => void
  onClose: () => void
}) {
  const { books, today, onClose } = props
  const { errors, busy, attempt, forget } = useSaving(onClose)
  const missed = missedDues(books, today)
  const left = money(sumOf(missed, (due) => leftOf(due, books.payments)))
  const [typed, setTyped] = useState(formatDigits(left))

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void attempt(async () => {
      const now = readAmount(form, 'left', 'Left to pay')
      if (!now) throw new FormError('Enter: Left to pay')
      await correctMissedLeft(db, books.bill.id, now, { dueId: missed[0]?.id ?? '', left })
      props.onSaved()
    })
  }

  return (
    <form onSubmit={submit} onChange={forget} autoComplete="off" aria-labelledby={props.titleId}>
      <Field label="Left to pay" hint="Such as with a penalty. The price of the next ones stays.">
        <AmountInput name="left" required value={typed} onValue={setTyped} />
      </Field>
      <Errors errors={errors} />
      <DialogActions busy={busy} onDelete={null} onClose={onClose} />
    </form>
  )
}
