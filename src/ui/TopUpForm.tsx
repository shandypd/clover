import { Pencil } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { db } from '../data/db.ts'
import { correctPayment, deletePayment, pay } from '../data/repository.ts'
import { clearedBy, correctable } from '../domain/changes.ts'
import { leftOf, missedDues, sumOf, type Books } from '../domain/dues.ts'
import { formatDigits, money, parseRupiah } from '../domain/money.ts'
import type { Payment } from '../domain/records.ts'
import { AmountInput, DateField, Errors, Field } from './fields.tsx'
import { FormError, isSureOfDay, readAmount, text } from './formInput.ts'
import { missedText, topUpText } from './format.ts'
import { useMayLeave } from './leaving.ts'
import { DialogActions } from './Modal.tsx'
import { useSaving } from './useSaving.ts'

/**
 * Records any amount towards what was missed of a bill, or corrects one already saved. It starts at all
 * that is left. For in a sheet, which names it.
 */
export function TopUpForm(props: {
  /** The id of the title of the sheet. */
  titleId: string
  /** The bill, as it was when the sheet opened. */
  books: Books
  /** The payment to correct. */
  saved?: Payment
  today: string
  /** Back from a payment opened from here. It then starts empty, or a tap on Save to be done would pay. */
  again?: boolean
  /** Opens what is left to pay, to correct it. */
  onLeft?: () => void
  /** The payments already made, below what to fill in. */
  history?: ReactNode
  /** Called with the id of the payment once it is saved, just before the dialog closes. */
  onSaved: (id: string) => void
  onDeleted?: () => void
  onClose: () => void
}) {
  const { books, saved, today, onClose, onLeft } = props
  const { errors, busy, attempt, forget } = useSaving(onClose)
  const mayLeave = useMayLeave()
  const fixing = saved && correctable(books, saved, today)
  const missed = fixing?.missed ?? missedDues(books, today)
  const owed = fixing?.owed ?? money(sumOf(missed, (due) => leftOf(due, books.payments)))
  const [typed, setTyped] = useState(props.again ? '' : formatDigits(saved?.amount ?? owed))
  const [ticked, setTicked] = useState(saved !== undefined && clearedBy(saved) > 0)
  const [day, setDay] = useState(saved?.date ?? today)
  const amount = parseRupiah(typed)
  // Of a payment to correct, only what it was for. Never one missed since.
  const { amount: clearable } = fixing?.itsOwn ?? owed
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
      if (!isSureOfDay(typedIn.date, saved?.date, today)) return false
      const clears = waived > 0
      if (saved) {
        await correctPayment(db, saved.id, { ...typedIn, clears }, saved.updatedAt)
        props.onSaved(saved.id)
      } else if (missed[0]) {
        const seen = { dueId: missed[0].id, left: owed }
        const draft = { ...typedIn, months: null, clears }
        props.onSaved(await pay(db, books.bill.id, draft, seen))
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
        <p className="quiet">{missedText(missed.length, missed[0]?.due ?? today, today)}</p>
      )}
      <form onSubmit={submit} onChange={forget} autoComplete="off" aria-labelledby={props.titleId}>
        <dl className="facts">
          <div>
            <dt>{saved ? 'Left without it' : 'Left to pay'}</dt>
            <dd>
              {onLeft ? (
                <button
                  type="button"
                  className="correct"
                  aria-label={`${formatDigits(owed)}, correct what is left`}
                  onClick={() => {
                    if (mayLeave()) onLeft()
                  }}
                >
                  {formatDigits(owed)}
                  <Pencil size={16} aria-hidden="true" />
                </button>
              ) : (
                formatDigits(owed)
              )}
            </dd>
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
        <Errors errors={errors} />
        {props.history}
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
