import { useState, type FormEvent, type ReactNode } from 'react'
import { db } from '../data/db.ts'
import { deletePayment, savePayment } from '../data/repository.ts'
import type { Missed } from '../domain/missed.ts'
import { formatDigits, money, parseRupiah, type Money } from '../domain/money.ts'
import type { Payment } from '../domain/records.ts'
import { topUpOf } from '../domain/topUps.ts'
import { AmountInput, DateField, Errors, Field } from './fields.tsx'
import { FormError, readAmount, text } from './formInput.ts'
import { missedText, topUpText } from './format.ts'
import { DialogActions } from './Modal.tsx'
import { useSaving } from './useSaving.ts'

/**
 * Records any amount towards what was missed of a bill, or corrects one already saved. It starts at all
 * that is left. For in a sheet, which names it.
 */
export function TopUpForm(props: {
  /** The id of the title of the sheet. */
  titleId: string
  /** What is missed, without the payment to correct. Null when others paid all of it. */
  missed: Missed | null
  /** What "Nothing left to pay" can clear, when that is not all: of a payment to correct, its own part. */
  clearable?: Money | undefined
  /** The payment to correct. */
  saved?: Payment
  today: string
  /** Back from a payment opened from here. It then starts empty, or a tap on Save to be done would pay. */
  again?: boolean
  /** The payments already made, below what to fill in. */
  history?: ReactNode
  /** Called with the id of the payment once it is saved, just before the dialog closes. */
  onSaved: (id: string) => void
  onDeleted?: () => void
  onClose: () => void
}) {
  const { missed, saved, today, onClose } = props
  const { errors, busy, attempt } = useSaving(onClose)
  const owed = missed?.owed ?? money(0)
  const [typed, setTyped] = useState(props.again ? '' : formatDigits(saved?.amount ?? owed))
  const [ticked, setTicked] = useState(saved?.waived !== undefined)
  const [day, setDay] = useState(saved?.date ?? today)
  const amount = parseRupiah(typed)
  const { amount: clearable } = props.clearable ?? owed
  const canClear = amount !== null && amount.amount < clearable
  const waived = canClear && ticked ? clearable - amount.amount : 0
  const left = amount ? owed.amount - amount.amount - waived : 0

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void attempt(async () => {
      const paid = readAmount(form, 'amount', 'Amount')
      if (!paid) throw new FormError('Enter: Amount')
      if (paid.amount === 0 && waived === 0) {
        throw new FormError('Enter an amount above 0, or tick Nothing left to pay')
      }
      const typedIn = { date: text(form, 'date'), amount: paid }
      if (saved) {
        const same = paid.amount === saved.amount.amount && waived === (saved.waived?.amount ?? 0)
        // What it was for stays unless what it pays changes, or it would count as an edit.
        const { billId, note } = saved
        const draft =
          same || !missed
            ? { ...saved, ...typedIn }
            : { ...typedIn, billId, note, ...topUpOf(missed, waived) }
        props.onSaved(await savePayment(db, saved.id, draft, saved.updatedAt))
      } else if (missed) {
        const { id: billId, name: note } = missed.bill
        const draft = { ...typedIn, billId, note, ...topUpOf(missed, waived) }
        props.onSaved(await savePayment(db, null, draft))
      }
    })
  }

  const remove = (id: string, name: string) => () => {
    if (window.confirm(`Delete this payment? What it paid of ${name} is owed again.`)) {
      void attempt(async () => {
        await deletePayment(db, id)
        props.onDeleted?.()
      })
    }
  }

  return (
    <>
      {saved ? (
        // As in the list it was opened from.
        <p className="quiet">{topUpText(saved)}</p>
      ) : (
        missed && (
          <p className="quiet">
            {missedText(missed.dues.length, missed.dues[0]?.due ?? today, today)}
          </p>
        )
      )}
      <form onSubmit={submit} autoComplete="off" aria-labelledby={props.titleId}>
        <dl className="facts">
          <div>
            <dt>{saved ? 'Left without it' : 'Left to pay'}</dt>
            <dd>{formatDigits(owed)}</dd>
          </div>
        </dl>
        <Field label="Amount">
          <AmountInput name="amount" required value={typed} onValue={setTyped} />
        </Field>
        {(left !== 0 || waived > 0) && (
          <small aria-live="polite">
            {left < 0
              ? `${formatDigits(money(-left))} more than what is left.`
              : `${formatDigits(money(left))} left after this.`}
          </small>
        )}
        {canClear && (
          <label className="check">
            <input
              type="checkbox"
              checked={ticked}
              onChange={(event) => setTicked(event.target.checked)}
            />
            <span>Nothing left to pay</span>
          </label>
        )}
        <DateField label="Date" name="date" required happened value={day} onChange={setDay} />
        {props.history}
        <Errors errors={errors} />
        <DialogActions
          busy={busy}
          nothingToSave={props.again === true && typed === ''}
          onDelete={saved ? remove(saved.id, saved.note) : null}
          onClose={onClose}
        />
      </form>
    </>
  )
}
