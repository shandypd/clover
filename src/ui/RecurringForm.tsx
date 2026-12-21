import { useState, type FormEvent } from 'react'
import { db } from '../data/db.ts'
import {
  addPaidBill,
  deleteRecurring,
  saveRecurring,
  type RecurringDraft,
} from '../data/repository.ts'
import { formatDigits, money, parseRupiah } from '../domain/money.ts'
import { monthAt, monthOf, periodOf, periodRange } from '../domain/period.ts'
import { newestFirst } from '../domain/order.ts'
import type { Payment, Recurring } from '../domain/records.ts'
import { newPriceFrom, nextDue, termsAt, withNext, type Due } from '../domain/recurring.ts'
import { AmountInput, DateField, Errors, Field, Switch } from './fields.tsx'
import { DialogActions, Modal } from './Modal.tsx'
import { FormError, amountText, readAmount, text } from './formInput.ts'
import { dueDay, periodShort } from './format.ts'
import { ListText } from './ListText.tsx'
import { useSaving } from './useSaving.ts'

const OFTEN: readonly (readonly [number, string])[] = [
  [1, 'Every month'],
  [2, 'Every 2 months'],
  [3, 'Every 3 months'],
  [6, 'Every 6 months'],
  [12, 'Every year'],
]
const OTHER = 'other'

/** Payments in sight before Show all. */
const RECENT = 3

/** Adds or edits a recurring payment. */
export function RecurringForm(props: {
  /** Null adds a new one. */
  bill: Recurring | null
  payments: readonly Payment[]
  /** What is unpaid of it, to show what should be saved. */
  dues: readonly Due[]
  today: string
  /** Pays the oldest unpaid one, also before it is due. */
  onPay: (due: Due) => void
  /** Opens a payment of it, to correct or delete. */
  onPayment: (payment: Payment) => void
  /** Called with the id of what was saved, just before the dialog closes. */
  onSaved?: (id: string) => void
  onClose: () => void
}) {
  const { bill, today, onClose } = props
  const { errors, busy, attempt } = useSaving(onClose)
  const due = bill && nextDue(bill, props.payments)
  const terms = bill && due ? termsAt(bill, props.payments, due) : null
  const listed = terms === null || OFTEN.some(([months]) => months === terms.everyMonths)

  const [amount, setAmount] = useState(amountText(terms?.amount))
  const [often, setOften] = useState(listed ? String(terms?.everyMonths ?? 1) : OTHER)
  const [otherMonths, setOtherMonths] = useState(listed ? '' : String(terms?.everyMonths))
  const [day, setDay] = useState(due ?? '')
  const [how, setHow] = useState<'new' | 'fix'>('new')
  const [edited, setEdited] = useState(false)
  const [allPaid, setAllPaid] = useState(false)
  const typed = parseRupiah(amount)
  const everyMonths = Number(often === OTHER ? otherMonths : often)
  const changed =
    terms !== null &&
    ((typed !== null && typed.amount !== terms.amount.amount) ||
      (everyMonths > 0 && everyMonths !== terms.everyMonths))
  // A monthly bill counts nothing before the month it is due in.
  const priceFrom =
    bill && day && everyMonths !== 1 ? newPriceFrom(bill, props.payments, day, today) : day

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void attempt(async () => {
      const price = readAmount(form, 'amount', 'Amount')
      if (!price) throw new FormError('Enter: Amount')
      if (!Number.isInteger(everyMonths)) throw new FormError('Enter whole months')
      const next = text(form, 'due')
      const fields = {
        name: text(form, 'name'),
        endDate: text(form, 'endDate') || null,
      }
      let draft: RecurringDraft
      const lastPaid = text(form, 'lastPaid')
      if (bill && due) {
        const terms = { amount: price, everyMonths }
        const priced = withNext(bill, props.payments, due, next, terms, how, today)
        const { startDate, firstDue, changes } = priced
        draft = {
          ...fields,
          startDate,
          firstDue,
          amount: priced.amount,
          everyMonths: priced.everyMonths,
          changes,
        }
      } else {
        draft = {
          ...fields,
          startDate: today,
          firstDue: next,
          amount: price,
          everyMonths,
          changes: [],
        }
      }
      const id =
        !bill && lastPaid
          ? await addPaidBill(db, draft, lastPaid)
          : await saveRecurring(db, bill?.id ?? null, draft, bill?.updatedAt)
      props.onSaved?.(id)
    })
  }

  const remove = (id: string, name: string) => () => {
    if (window.confirm(`Delete ${name}? Its payments stay in your backups.`)) {
      void attempt(() => deleteRecurring(db, id))
    }
  }
  const next = props.dues[0]
  const facts = savingFacts(props.dues, today)
  const paid = bill
    ? props.payments
        .filter(({ billId, deletedAt }) => billId === bill.id && deletedAt === null)
        .sort(newestFirst)
    : []

  return (
    <Modal labelledBy="recurring-title" onClose={onClose}>
      <h2 id="recurring-title">{bill ? 'Edit bill' : 'Add a bill'}</h2>
      <form
        onSubmit={submit}
        onChange={() => setEdited(true)}
        autoComplete="off"
        aria-labelledby="recurring-title"
      >
        {facts.length > 0 && (
          <dl className="facts">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        <Field label="Name">
          <input
            name="name"
            required
            maxLength={200}
            placeholder="Internet, car tax"
            defaultValue={bill?.name}
          />
        </Field>
        <div className="pair">
          <Field label="Amount">
            <AmountInput name="amount" required value={amount} onValue={setAmount} />
          </Field>
          <DateField label="Next due" name="due" required value={day} onChange={setDay} />
        </div>
        {!bill && (
          <DateField
            label="Last paid"
            name="lastPaid"
            hint="If you paid it before. Saving for the next one counts from then."
            value=""
          />
        )}
        <Field label="How often">
          <select value={often} onChange={(event) => setOften(event.target.value)}>
            {OFTEN.map(([months, label]) => (
              <option key={months} value={months}>
                {label}
              </option>
            ))}
            <option value={OTHER}>Other</option>
          </select>
        </Field>
        {often === OTHER && (
          <Field label="Months between payments">
            <input
              name="months"
              inputMode="numeric"
              required
              value={otherMonths}
              onChange={(event) => setOtherMonths(event.target.value)}
            />
          </Field>
        )}
        {changed && (
          <div>
            <Switch
              label="Change"
              options={[
                { value: 'new', label: 'New price' },
                { value: 'fix', label: 'Fix a mistake' },
              ]}
              value={how}
              onChange={setHow}
            />
            <small>
              {how === 'fix'
                ? 'Earlier months change too.'
                : priceFrom && `Counts from ${periodShort(monthAt(monthOf(priceFrom)), today)} on.`}
            </small>
          </div>
        )}
        {bill && (
          <DateField
            label="Ends on"
            name="endDate"
            hint="Nothing is due after it. Leave empty if it goes on."
            value={bill.endDate ?? ''}
          />
        )}
        {next && (
          <button
            type="button"
            className="tonal"
            onClick={() => {
              // The form closes for the payment, with what was changed in it.
              if (!edited || window.confirm('Pay without saving your changes? They are lost.')) {
                props.onPay(next)
              }
            }}
          >
            Pay now
          </button>
        )}
        {paid.length > 0 && (
          <section>
            <h3>Paid</h3>
            <ul className="bills">
              {(allPaid ? paid : paid.slice(0, RECENT)).map((payment) => (
                <li key={payment.id}>
                  <button
                    type="button"
                    className="row"
                    onClick={() => {
                      if (!edited || window.confirm('Leave without saving your changes?')) {
                        props.onPayment(payment)
                      }
                    }}
                  >
                    <ListText
                      name={dueDay(payment.date, today)}
                      detail={
                        payment.months > 1
                          ? `${payment.months} months from ${dueDay(payment.due, today)}`
                          : `Due ${dueDay(payment.due, today)}`
                      }
                    />
                    <span className="amount">{formatDigits(payment.amount)}</span>
                  </button>
                </li>
              ))}
            </ul>
            {!allPaid && paid.length > RECENT && (
              <button type="button" className="chip" onClick={() => setAllPaid(true)}>
                Show all {paid.length}
              </button>
            )}
          </section>
        )}
        <Errors errors={errors} />
        <DialogActions
          busy={busy}
          onDelete={bill && remove(bill.id, bill.name)}
          onClose={onClose}
        />
      </form>
    </Modal>
  )
}

/**
 * What the list leaves out of the bill's row: what it adds to each month, or the month saving starts
 * in, and what it should have by the end of this one, missed and due ones in full.
 */
function savingFacts(dues: readonly Due[], today: string): (readonly [string, string])[] {
  const facts: (readonly [string, string])[] = []
  const monthly = dues.reduce((sum, { saving }) => sum + saving.monthly.amount, 0)
  const shouldHave = dues.reduce((sum, { saving }) => sum + saving.shouldHave.amount, 0)
  // The last one listed is the one saved for ahead.
  const ahead = dues.at(-1)?.saving
  if (monthly > 0) {
    facts.push(['Set aside each month', formatDigits(money(monthly))])
  } else if (ahead && ahead.from > today) {
    const when = periodShort(periodOf(ahead.from), today)
    facts.push([`Set aside from ${when}`, formatDigits(ahead.share)])
  }
  if (shouldHave > 0 && shouldHave !== monthly) {
    const monthEnd = periodRange(periodOf(today)).last
    facts.push([`Should have by ${dueDay(monthEnd, today)}`, formatDigits(money(shouldHave))])
  }
  return facts
}
