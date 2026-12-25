import { useState, type FormEvent } from 'react'
import { db } from '../data/db.ts'
import {
  addPaidBill,
  deleteRecurring,
  saveRecurring,
  type RecurringDraft,
} from '../data/repository.ts'
import { formatDigits, money, parseRupiah } from '../domain/money.ts'
import { periodOf } from '../domain/period.ts'
import { newestFirst } from '../domain/order.ts'
import type { Payment, Recurring } from '../domain/records.ts'
import {
  countsFrom,
  lastPayment,
  nextComing,
  termsAt,
  withComing,
  type Due,
} from '../domain/recurring.ts'
import { paidUntilText } from '../domain/rules.ts'
import { isTopUp } from '../domain/topUps.ts'
import { AmountInput, DateField, Errors, Field, Switch } from './fields.tsx'
import { DialogActions } from './Modal.tsx'
import { FormError, amountText, readAmount, readBuffer, text } from './formInput.ts'
import { dueDay, fitted, missedDay, oftenLabel, periodShort, TARGET, THIS_MONTH } from './format.ts'
import { useMayLeave } from './leaving.ts'
import { ListText } from './ListText.tsx'
import { BufferField } from './recurringFields.tsx'
import { useSaving } from './useSaving.ts'

const OFTEN: readonly number[] = [1, 2, 3, 6, 12]
const OTHER = 'other'

/** Payments in sight before Show all. */
const RECENT = 3

/** Adds or edits a recurring payment. For in a sheet, which names it. */
export function RecurringForm(props: {
  /** The id of the title of the sheet. */
  titleId: string
  /** Null adds a new one. */
  bill: Recurring | null
  payments: readonly Payment[]
  /** What is unpaid of it, to show what should be saved. */
  dues: readonly Due[]
  /** The buffer it has without its own. */
  defaultBuffer: number
  today: string
  /** Opens a payment of it, to correct or delete. */
  onPayment?: (payment: Payment) => void
  /** Called with the id of what was saved, just before the dialog closes. */
  onSaved?: (id: string) => void
  onClose: () => void
}) {
  const { bill, today, onClose } = props
  const { errors, busy, attempt } = useSaving(onClose)
  const mayLeave = useMayLeave()
  // What was missed was due already, so only what is coming can move.
  const due = bill && nextComing(bill, props.payments, today)
  const terms = bill && due ? termsAt(bill, props.payments, due) : null
  const listed = terms === null || OFTEN.includes(terms.everyMonths)

  const [amount, setAmount] = useState(amountText(terms?.amount))
  const [often, setOften] = useState(listed ? String(terms?.everyMonths ?? 1) : OTHER)
  const [otherMonths, setOtherMonths] = useState(listed ? '' : String(terms?.everyMonths))
  const [day, setDay] = useState(due ?? '')
  const [how, setHow] = useState<'new' | 'fix'>('new')
  const [allPaid, setAllPaid] = useState(false)
  const typed = parseRupiah(amount)
  const everyMonths = Number(often === OTHER ? otherMonths : often)
  const changed =
    terms !== null &&
    ((typed !== null && typed.amount !== terms.amount.amount) ||
      (everyMonths > 0 && everyMonths !== terms.everyMonths))
  // A new price is for what was missed too, unless that came more or less often, so cost another time.
  const missed = props.dues.filter(({ overdue }) => overdue)
  const repriced = missed.filter((one) => one.everyMonths === everyMonths)
  const priced = repriced[0]?.due ?? day
  const priceFrom =
    priced && everyMonths > 0 ? countsFrom(priced, Math.floor(everyMonths), today) : null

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
        const last = lastPayment(bill, props.payments)
        // The first due date once it is paid. The bill still has it, so saving would see no change.
        if (last && next !== due && next === bill.firstDue) {
          throw new FormError(paidUntilText(last.due))
        }
        const missed = props.dues.findLast(({ overdue }) => overdue)
        if (missed && next !== due && next <= missed.due) {
          throw new FormError(
            `Next due must be after ${dueDay(missed.due, today)}, which was missed`,
          )
        }
        const terms = { amount: price, everyMonths }
        const { endDate } = fields
        // It had ended, and goes on again from what the form says is next.
        const restarts =
          bill.endDate !== null && bill.endDate < due && (endDate === null || endDate >= due)
        const edited = withComing(bill, props.payments, next, terms, how, today, restarts)
        const { startDate, firstDue, changes, missed: missedBefore, dayOfMonth } = edited
        draft = {
          ...fields,
          startDate,
          firstDue,
          amount: edited.amount,
          everyMonths: edited.everyMonths,
          changes,
          ...(missedBefore && { missed: missedBefore }),
          ...(dayOfMonth && { dayOfMonth }),
          buffer: readBuffer(form),
        }
      } else {
        draft = {
          ...fields,
          startDate: today,
          firstDue: next,
          amount: price,
          everyMonths,
          changes: [],
          buffer: null,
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
  const facts = savingFacts(props.dues, today)
  const paid = bill
    ? props.payments
        .filter(({ billId, deletedAt }) => billId === bill.id && deletedAt === null)
        .sort(newestFirst)
    : []

  return (
    <form onSubmit={submit} autoComplete="off" aria-labelledby={props.titleId}>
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
          {OFTEN.map((months) => (
            <option key={months} value={months}>
              {oftenLabel(months)}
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
              : priceFrom && `Counts from ${periodShort(priceFrom, today)} on.`}
            {repriced.length < missed.length && ' What was missed keeps its price.'}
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
      {bill && <BufferField buffer={bill.buffer} byDefault={props.defaultBuffer} price={typed} />}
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
                    if (mayLeave()) props.onPayment?.(payment)
                  }}
                >
                  <ListText
                    name={dueDay(payment.date, today)}
                    detail={
                      isTopUp(payment)
                        ? `Missed since ${missedDay(payment.due, today)}`
                        : payment.months > 1
                          ? `${payment.months} months from ${dueDay(payment.due, today)}`
                          : `Due ${dueDay(payment.due, today)}`
                    }
                  />
                  <span className="amount" style={fitted(formatDigits(payment.amount))}>
                    {formatDigits(payment.amount)}
                  </span>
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
      <DialogActions busy={busy} onDelete={bill && remove(bill.id, bill.name)} onClose={onClose} />
    </form>
  )
}

/**
 * What this bill adds to this month, or the month saving starts in, and what it should have by the end
 * of this one, missed and due ones in full.
 */
function savingFacts(dues: readonly Due[], today: string): (readonly [string, string])[] {
  const facts: (readonly [string, string])[] = []
  const monthly = dues.reduce((sum, { saving }) => sum + saving.monthly.amount, 0)
  const shouldHave = dues.reduce((sum, { saving }) => sum + saving.shouldHave.amount, 0)
  // The last one listed is the one saved for ahead.
  const ahead = dues.at(-1)?.saving
  if (monthly > 0) {
    facts.push([THIS_MONTH, formatDigits(money(monthly))])
  } else if (ahead && ahead.from > today) {
    const when = periodShort(periodOf(ahead.from), today)
    facts.push([`Set aside from ${when}`, formatDigits(ahead.share)])
  }
  if (shouldHave > 0 && shouldHave !== monthly) {
    facts.push([TARGET, formatDigits(money(shouldHave))])
  }
  return facts
}
