import { useState, type FormEvent, type ReactNode } from 'react'
import { db } from '../data/db.ts'
import { correctPayment, deletePayment, pay } from '../data/repository.ts'
import { withBuffer } from '../domain/buffer.ts'
import { correctable, coverings } from '../domain/changes.ts'
import { comingAt, costOf, type Books } from '../domain/dues.ts'
import { formatDigits, formatMoney, money, parseRupiah } from '../domain/money.ts'
import type { Payment } from '../domain/records.ts'
import { AmountInput, DateField, Errors, Field } from './fields.tsx'
import { FormError, isSureOfDay, readAmount, text } from './formInput.ts'
import { dueDay, missedDay, perText } from './format.ts'
import { DialogActions } from './Modal.tsx'
import { CoversField } from './recurringFields.tsx'
import { useSaving } from './useSaving.ts'

/**
 * Records one payment of what is due next, for one due date or more at once, or corrects one already
 * saved. The bill shows as unpaid again for what a deleted payment covered. What was missed is paid in
 * TopUpForm. For in a sheet, which names it.
 */
export function PayForm(props: {
  /** The id of the title of the sheet. */
  titleId: string
  /** The bill, as it was when the sheet opened. */
  books: Books
  /** The payment to correct. */
  saved?: Payment
  /** The percentage saved on top of the price. */
  buffer: number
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
  const { books, saved, buffer, today, onClose } = props
  const { name } = books.bill
  const { errors, busy, attempt, forget } = useSaving(onClose)
  const choices = saved
    ? correctable(books, saved, today).coverings
    : coverings(books, comingAt(books, today))
  const [one] = choices
  /** What the saved payment is for. Not found when another device paid some of it too. */
  const had = saved && choices.find(({ dues }) => dues.length === saved.paidTo.length)
  const first = books.dues.find(({ id }) => id === (saved?.paidTo[0]?.dueId ?? one?.dues[0]?.id))

  const [picked, setPicked] = useState<number | null>(null)
  const [typed, setTyped] = useState<string | null>(props.again ? '' : null)
  const [chosen, setChosen] = useState<boolean | null>(null)
  const [day, setDay] = useState(saved?.date ?? today)

  const months = picked ?? (saved ? had?.months : one?.months)
  const covering = choices.find((choice) => choice.months === months)
  const usual = usualOf()
  const amount = typed === null ? usual : parseRupiah(typed)
  const several = !saved && covering !== undefined && covering.dues.length > 1
  const newPrice = !saved && !several && amount !== null && amount.amount !== usual.amount
  const asksToKeep = several || newPrice
  // Another price is likely here to stay. Paying for longer is a choice to make each time.
  const keep = asksToKeep && (chosen ?? newPrice)
  // Whoever pays only a part would else not know that the rest is not owed any more.
  const isLess = newPrice && amount.amount > 0 && amount.amount < usual.amount
  const cheaper = several && amount ? usual.amount - amount.amount : 0
  // Several that all count as paid, also for less than what they cost, once another amount is typed in
  // a saved payment. One that sets the price is not short of it.
  const together = saved && !saved.replaced && typed !== null ? (covering?.dues.length ?? 0) : 0
  const short = covering && amount && together > 1 ? covering.usual.amount - amount.amount : 0

  /** What these months cost one due date at a time, or what was paid for the months it had. */
  function usualOf() {
    if (!saved) return covering?.usual ?? money(0)
    if (!had || !covering || covering === had) return saved.amount
    if (!saved.replaced) return covering.usual
    return costOf({ amount: saved.amount, everyMonths: had.months }, covering.months)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void attempt(async () => {
      const paid = readAmount(form, 'amount', 'Amount')
      if (!paid) throw new FormError('Enter: Amount')
      const typedIn = { date: text(form, 'date'), amount: paid }
      if (!isSureOfDay(typedIn.date, saved?.date, today)) return false
      if (saved) {
        const correction = { ...typedIn, ...(months !== undefined && { months }) }
        await correctPayment(db, saved.id, correction, saved.updatedAt)
        props.onSaved(saved.id)
      } else if (one?.dues[0] && months !== undefined) {
        const draft = { ...typedIn, months, setsPrice: keep }
        const seen = { dueId: one.dues[0].id, left: one.usual }
        props.onSaved(await pay(db, books.bill.id, draft, seen))
      }
    })
  }

  const remove = (id: string, due: string) => () => {
    const isLong = (saved?.paidTo.length ?? 0) > 1
    const unpaid = `${isLong ? 'from' : 'for'} ${due < today ? missedDay(due, today) : dueDay(due, today)}`
    if (window.confirm(`Delete this payment? ${name} shows as unpaid ${unpaid}.`)) {
      void attempt(async () => {
        await deletePayment(db, id)
        props.onDeleted?.()
      })
    }
  }

  return (
    <>
      {first && <p className="quiet">Due {dueDay(first.due, today)}</p>}
      <form onSubmit={submit} onChange={forget} autoComplete="off" aria-labelledby={props.titleId}>
        <Field label="Amount">
          <AmountInput
            name="amount"
            required
            value={typed ?? formatDigits(usual)}
            onValue={setTyped}
          />
        </Field>
        {isLess && (
          <small aria-live="polite">
            Counts as paid in full.
            {keep && ` The next ones cost ${formatDigits(amount)} too.`}
          </small>
        )}
        <DateField label="Date" name="date" required happened value={day} onChange={setDay} />
        {months !== undefined && (
          <CoversField
            choices={choices.map((choice) => choice.months)}
            value={months}
            onChange={(count) => {
              setPicked(count)
              // Choosing how long is a start on paying, so what it costs shows.
              if (typed === '') setTyped(null)
            }}
          />
        )}
        {short > 0 ? (
          <small>
            {together === 2 ? 'Both' : `All ${together}`} count as paid, for{' '}
            {formatDigits(money(short))} less than usual.
          </small>
        ) : (
          cheaper > 0 && (
            <p className="success">{formatMoney(money(cheaper))} less than paying as usual</p>
          )
        )}
        {asksToKeep && amount && months !== undefined && (
          <label className="check">
            <input
              type="checkbox"
              checked={keep}
              onChange={(event) => setChosen(event.target.checked)}
            />
            <span>
              {several ? `Save for the next ${months} months too` : 'Use this amount next time'}
            </span>
            {several && (
              <small>
                {formatDigits(money(Math.ceil(withBuffer(amount, buffer).amount / months)))}{' '}
                {perText(1)}. Otherwise saving pauses.
              </small>
            )}
          </label>
        )}
        <Errors errors={errors} />
        {props.history}
        <DialogActions
          busy={busy}
          nothingToSave={props.again === true && typed === ''}
          onDelete={saved && first ? remove(saved.id, first.due) : null}
          onClose={onClose}
        />
      </form>
    </>
  )
}
