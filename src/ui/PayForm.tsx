import { useState, type FormEvent } from 'react'
import { db } from '../data/db.ts'
import { deletePayment, savePayment } from '../data/repository.ts'
import { formatDigits, formatMoney, money, parseRupiah } from '../domain/money.ts'
import type { Payment, RecordSet } from '../domain/records.ts'
import { amountFor, costOf, perMonth, termsAt, withMonths, type Due } from '../domain/recurring.ts'
import { AmountInput, DateField, Errors, Field } from './fields.tsx'
import { FormError, readAmount, text } from './formInput.ts'
import { dueDay } from './format.ts'
import { DialogActions, Modal } from './Modal.tsx'
import { CoversField } from './recurringFields.tsx'
import { useSaving } from './useSaving.ts'

/**
 * Records one payment of a bill, for one period or more at once, or corrects one already saved. The
 * bill shows as unpaid again for what a deleted payment covered.
 */
export function PayForm(props: {
  /** The due date to pay, or a payment to correct. */
  paying: Due | Payment
  records: RecordSet
  today: string
  /** Called with the bill's id once a new payment is saved, just before the dialog closes. */
  onPaid?: (billId: string) => void
  onClose: () => void
}) {
  const { paying, records, today, onClose } = props
  const saved = 'billId' in paying ? paying : null
  const bill = saved
    ? records.recurring.find(({ id }) => id === saved.billId)
    : (paying as Due).bill
  const due = saved ? saved.due : (paying as Due).due
  const name = bill?.name ?? saved?.note ?? ''
  // The price before this payment, which it may change.
  const others = records.payments.filter(({ id }) => id !== saved?.id)
  const terms = bill
    ? termsAt(bill, others, due)
    : { amount: saved?.amount ?? money(0), everyMonths: saved?.months ?? 1 }
  const { errors, busy, attempt } = useSaving(onClose)

  const [months, setMonths] = useState(saved?.months ?? terms.everyMonths)
  const [typed, setTyped] = useState<string | null>(null)
  const [chosen, setChosen] = useState<boolean | null>(null)
  const [day, setDay] = useState(saved?.date ?? today)

  // What the same months cost one period at a time, or what was paid for the months it had.
  const usual = saved ? amountFor(saved, months, records) : costOf(terms, months)
  const amount = typed === null ? usual : parseRupiah(typed)
  const longer = months > terms.everyMonths
  const different = amount !== null && amount.amount !== terms.amount.amount
  // A higher price is likely here to stay. Paying for longer is a choice to make each time.
  const keep = chosen ?? (!longer && different && amount.amount > terms.amount.amount)
  const cheaper = longer && amount ? costOf(terms, months).amount - amount.amount : 0

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void attempt(async () => {
      const paid = readAmount(form, 'amount', 'Amount')
      if (!paid) throw new FormError('Enter: Amount')
      const fields = { date: text(form, 'date'), amount: paid, billId: bill?.id ?? '', note: name }
      if (saved) {
        // A correction keeps whether it set the price, and how often the bill comes.
        const { billId, setsPrice, everyMonths } = saved
        const link = withMonths({ due, setsPrice, months: saved.months, everyMonths }, months)
        await savePayment(db, saved.id, { ...fields, billId, ...link }, saved.updatedAt)
      } else {
        const setsPrice = keep && (longer || different)
        await savePayment(db, null, { ...fields, due, months, setsPrice })
        props.onPaid?.(fields.billId)
      }
    })
  }

  const remove = (id: string) => () => {
    if (window.confirm(`Delete this payment? ${name} shows as unpaid for ${dueDay(due, today)}.`)) {
      void attempt(() => deletePayment(db, id))
    }
  }

  return (
    <Modal labelledBy="pay-title" onClose={onClose}>
      <h2 id="pay-title">{saved ? `Payment of ${name}` : `Pay ${name}`}</h2>
      <p className="quiet">Due {dueDay(due, today)}</p>
      <form onSubmit={submit} autoComplete="off" aria-labelledby="pay-title">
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
          everyMonths={saved ? 1 : terms.everyMonths}
          defaultValue={months}
          onChange={(count) => {
            setMonths(count)
          }}
        />
        {cheaper > 0 && !saved && (
          <p className="success">{formatMoney(money(cheaper))} less than paying as usual</p>
        )}
        {!saved && (longer || different) && amount && (
          <label className="check">
            <input
              type="checkbox"
              checked={keep}
              onChange={(event) => setChosen(event.target.checked)}
            />
            <span>
              {longer ? `Save for the next ${months} months too` : 'Use this amount next time'}
            </span>
            {longer && (
              <small>
                {formatDigits(perMonth({ amount, everyMonths: months }))} a month. Otherwise saving
                pauses.
              </small>
            )}
          </label>
        )}
        <Errors errors={errors} />
        <DialogActions busy={busy} onDelete={saved && remove(saved.id)} onClose={onClose} />
      </form>
    </Modal>
  )
}
