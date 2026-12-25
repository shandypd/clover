import { useState, type FormEvent, type ReactNode } from 'react'
import { db } from '../data/db.ts'
import { deletePayment, savePayment } from '../data/repository.ts'
import { bufferOf, withBuffer } from '../domain/buffer.ts'
import { countsCovered, countsToCorrect, monthChoices, type ToPay } from '../domain/missed.ts'
import { formatDigits, formatMoney, money, parseRupiah } from '../domain/money.ts'
import type { Payment, RecordSet } from '../domain/records.ts'
import { amountFor, perMonth, termsAt, usualCost, withMonths } from '../domain/recurring.ts'
import { AmountInput, DateField, Errors, Field } from './fields.tsx'
import { FormError, readAmount, text } from './formInput.ts'
import { dueDay, missedDay, perText } from './format.ts'
import { DialogActions } from './Modal.tsx'
import { CoversField } from './recurringFields.tsx'
import { useSaving } from './useSaving.ts'

/**
 * Records one payment of a bill that is not missed, for one period or more at once, or corrects one
 * already saved. The bill shows as unpaid again for what a deleted payment covered. What was missed is
 * paid in TopUpForm. For in a sheet, which names it.
 */
export function PayForm(props: {
  /** The id of the title of the sheet. */
  titleId: string
  /** What to pay, or a payment to correct. */
  paying: ToPay | Payment
  records: RecordSet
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
  const { paying, records, today, onClose } = props
  const [saved, fresh] = 'billId' in paying ? [paying, null] : [null, paying]
  const bill = fresh ? fresh.bill : records.recurring.find(({ id }) => id === saved.billId)
  const { due } = paying
  const name = bill?.name ?? saved?.note ?? ''
  // The price before this payment, which it may change.
  const others = records.payments.filter(({ id }) => id !== saved?.id)
  const terms = bill
    ? termsAt(bill, others, due)
    : { amount: saved?.amount ?? money(0), everyMonths: saved?.months ?? 1 }
  const { errors, busy, attempt } = useSaving(onClose)

  const [picked, setPicked] = useState<number | null>(null)
  const [typed, setTyped] = useState<string | null>(props.again ? '' : null)
  const [chosen, setChosen] = useState<boolean | null>(null)
  const [day, setDay] = useState(saved?.date ?? today)

  const typedAmount = typed === null ? null : parseRupiah(typed)
  const months = picked ?? (saved ? saved.months : terms.everyMonths)
  // What the same months cost one period at a time, or what was paid for the months it had.
  const usual = saved ? amountFor(saved, months, records) : usualCost(fresh, others, months)
  const amount = typed === null ? usual : typedAmount
  const several = months > terms.everyMonths
  const newPrice = !several && amount !== null && amount.amount !== terms.amount.amount
  const asksToKeep = several || newPrice
  // Another price is likely here to stay. Paying for longer is a choice to make each time.
  const keep = asksToKeep && (chosen ?? newPrice)
  const buffer = bill ? bufferOf(bill, records.settings) : 0
  const cheaper = several && amount ? usual.amount - amount.amount : 0
  // Those that a saved payment covers, to say what deleting it does, and those it could.
  const covered = saved && bill ? countsCovered(bill, records.payments, saved) : []
  const counts =
    saved && bill
      ? countsToCorrect(bill, records.payments, saved, today)
      : [saved?.months ?? months]
  // Several that all count as paid, also for less than what they cost, once another amount is typed in
  // a saved payment. One that sets the price is not short of it.
  const corrected = saved && bill && !saved.setsPrice && typed !== null ? bill : null
  const together = corrected ? countsCovered(corrected, others, { due, months }) : []
  const short =
    bill && amount && together.length > 1
      ? usualCost({ bill, due }, others, together.at(-1) ?? 0).amount - amount.amount
      : 0

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void attempt(async () => {
      const paid = readAmount(form, 'amount', 'Amount')
      if (!paid) throw new FormError('Enter: Amount')
      const typedIn = { date: text(form, 'date'), amount: paid }
      if (saved) {
        // A correction keeps the rest, also the name the bill had, or it would count as an edit.
        const { setsPrice, everyMonths } = saved
        const link = withMonths({ due, setsPrice, months: saved.months, everyMonths }, months)
        props.onSaved(
          await savePayment(db, saved.id, { ...saved, ...typedIn, ...link }, saved.updatedAt),
        )
      } else {
        const link = { billId: fresh.bill.id, note: name, due, months, setsPrice: keep }
        props.onSaved(await savePayment(db, null, { ...typedIn, ...link }))
      }
    })
  }

  const remove = (id: string) => () => {
    const unpaid = `${covered.length > 1 ? 'from' : 'for'} ${due < today ? missedDay(due, today) : dueDay(due, today)}`
    if (window.confirm(`Delete this payment? ${name} shows as unpaid ${unpaid}.`)) {
      void attempt(async () => {
        await deletePayment(db, id)
        props.onDeleted?.()
      })
    }
  }

  return (
    <>
      <p className="quiet">Due {dueDay(due, today)}</p>
      <form onSubmit={submit} autoComplete="off" aria-labelledby={props.titleId}>
        <Field label="Amount">
          <AmountInput
            name="amount"
            required
            value={typed ?? formatDigits(usual)}
            onValue={setTyped}
          />
        </Field>
        <DateField label="Date" name="date" required happened value={day} onChange={setDay} />
        <CoversField
          // A payment saved may cover fewer months than the bill comes every since.
          choices={saved ? monthChoices(1, counts, 1) : monthChoices(terms.everyMonths)}
          value={months}
          onChange={(count) => {
            setPicked(count)
            // Choosing how long is a start on paying, so what it costs shows.
            if (typed === '') setTyped(null)
          }}
        />
        {short > 0 ? (
          <small>
            {together.length === 2 ? 'Both' : `All ${together.length}`} count as paid, for{' '}
            {formatDigits(money(short))} less than usual.
          </small>
        ) : (
          cheaper > 0 &&
          !saved && (
            <p className="success">{formatMoney(money(cheaper))} less than paying as usual</p>
          )
        )}
        {!saved && asksToKeep && amount && (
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
                {formatDigits(
                  perMonth({ amount: withBuffer(amount, buffer), everyMonths: months }),
                )}{' '}
                {perText(1)}. Otherwise saving pauses.
              </small>
            )}
          </label>
        )}
        {props.history}
        <Errors errors={errors} />
        <DialogActions
          busy={busy}
          nothingToSave={props.again === true && typed === ''}
          onDelete={saved && remove(saved.id)}
          onClose={onClose}
        />
      </form>
    </>
  )
}
