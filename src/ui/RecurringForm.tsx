import { useState, type FormEvent, type ReactNode } from 'react'
import { db } from '../data/db.ts'
import { addBill, deleteBill, saveBill } from '../data/repository.ts'
import { comingOf, sumOf, type Books, type Due } from '../domain/dues.ts'
import { formatDigits, money, parseRupiah } from '../domain/money.ts'
import { monthAt, monthOf, periodOf } from '../domain/period.ts'
import { AmountInput, DateField, Errors, Field } from './fields.tsx'
import { DialogActions } from './Modal.tsx'
import { FormError, amountText, readAmount, readBuffer, text } from './formInput.ts'
import { oftenLabel, periodShort, TARGET, THIS_MONTH } from './format.ts'
import { BufferField } from './recurringFields.tsx'
import { useSaving } from './useSaving.ts'

const OFTEN: readonly number[] = [1, 2, 3, 6, 12]
const OTHER = 'other'

/** Adds or edits a recurring payment. For in a sheet, which names it. */
export function RecurringForm(props: {
  /** The id of the title of the sheet. */
  titleId: string
  /** Null adds a new one. */
  books: Books | null
  /** What is unpaid of it, to show what should be saved. */
  dues: readonly Due[]
  /** The buffer it has without its own. */
  defaultBuffer: number
  today: string
  /** Its payments, for one that has ended and so cannot be paid, which would show them. */
  history?: ReactNode
  /** Called with the id of what was saved, just before the dialog closes. */
  onSaved: (id: string) => void
  onDeleted?: () => void
  onClose: () => void
}) {
  const { books, today, onClose } = props
  const bill = books?.bill ?? null
  const { errors, busy, attempt, forget } = useSaving(onClose)
  // What was missed was due already, so only what is coming can change.
  const coming = books ? comingOf(books, today) : undefined
  const listed = !coming || OFTEN.includes(coming.everyMonths)

  const [amount, setAmount] = useState(amountText(coming?.amount))
  const [often, setOften] = useState(listed ? String(coming?.everyMonths ?? 1) : OTHER)
  const [otherMonths, setOtherMonths] = useState(listed ? '' : String(coming?.everyMonths))
  const [day, setDay] = useState(coming?.due ?? '')
  const typed = parseRupiah(amount)
  const everyMonths = Number(often === OTHER ? otherMonths : often)
  const changed =
    coming !== undefined &&
    ((typed !== null && typed.amount !== coming.amount.amount) ||
      (everyMonths > 0 && everyMonths !== coming.everyMonths))
  const isMissed = props.dues.some(({ overdue }) => overdue)
  // Months that are over keep what they asked, and one paid ahead is not saved for yet.
  const from = day && Math.max(monthOf(today), monthOf(day) - Math.floor(everyMonths))
  const priceFrom = from && everyMonths > 0 ? monthAt(Math.min(monthOf(day), from)) : null

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void attempt(async () => {
      const price = readAmount(form, 'amount', 'Amount')
      if (!price) throw new FormError('Enter: Amount')
      if (!Number.isInteger(everyMonths)) throw new FormError('Enter whole months')
      const draft = {
        name: text(form, 'name'),
        amount: price,
        everyMonths,
        due: text(form, 'due'),
        endDate: text(form, 'endDate') || null,
        buffer: bill ? readBuffer(form) : null,
      }
      if (bill) {
        await saveBill(db, bill.id, draft, { updatedAt: bill.updatedAt, due: coming?.due })
        props.onSaved(bill.id)
      } else {
        props.onSaved(await addBill(db, draft, text(form, 'lastPaid') || null))
      }
    })
  }

  const remove = (id: string, name: string) => () => {
    if (window.confirm(`Delete ${name}? Its payments stay in your backups.`)) {
      void attempt(async () => {
        await deleteBill(db, id)
        props.onDeleted?.()
      })
    }
  }
  const facts = savingFacts(props.dues, today)

  return (
    <form onSubmit={submit} onChange={forget} autoComplete="off" aria-labelledby={props.titleId}>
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
      {changed && priceFrom && (
        <small>
          Counts from {periodShort(priceFrom, today)} on.
          {isMissed && ' What was missed stays as it is.'}
        </small>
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
      <Errors errors={errors} />
      {props.history}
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
  const monthly = sumOf(dues, ({ saving }) => saving.monthly.amount)
  const shouldHave = sumOf(dues, ({ saving }) => saving.shouldHave.amount)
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
