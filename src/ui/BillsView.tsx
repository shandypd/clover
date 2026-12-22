import { useLiveQuery } from 'dexie-react-hooks'
import { Repeat } from 'lucide-react'
import { useEffect, useState } from 'react'
import { db, readRecords } from '../data/db.ts'
import { rowsOf, type Row, type RowNote } from '../domain/dueRows.ts'
import { formatDigits } from '../domain/money.ts'
import { periodOf } from '../domain/period.ts'
import type { Payment, Recurring } from '../domain/records.ts'
import { setAside, type Due } from '../domain/recurring.ts'
import { dueDay, endText, fitted, oftenLabel, periodShort } from './format.ts'
import { ListText } from './ListText.tsx'
import { whenFound } from './motion.ts'
import { PageTitle } from './PageHead.tsx'
import { AddToList, Empty, Loading } from './PageStates.tsx'
import { PayForm } from './PayForm.tsx'
import { RecurringForm } from './RecurringForm.tsx'
import { SetAsideCard } from './SetAsideCard.tsx'

type Open =
  | { kind: 'edit'; bill: Recurring | null }
  | { kind: 'pay'; due: Due }
  | { kind: 'payment'; payment: Payment }
  | null

/** Bills that come back, and what to set aside for them each month. */
export function BillsView({ today }: { today: string }) {
  const [open, setOpenSheet] = useState<Open>(null)
  /** A bill just added or paid, to bring into sight once its row is there. Each time a new one. */
  const [saved, setSaved] = useState<{ id: string } | null>(null)
  /** A bill just paid, whose row says so until something else is opened. */
  const [paid, setPaid] = useState<string | null>(null)
  const records = useLiveQuery(() => readRecords(db))
  useEffect(() => {
    if (!saved) return
    const find = () => document.querySelector(`[data-entry="${saved.id}"]`)
    return whenFound(find, (row) => void row.scrollIntoView({ block: 'nearest' }))
  }, [saved])
  const setOpen = (next: Open) => {
    setPaid(null)
    setOpenSheet(next)
  }
  if (!records) return <Loading />

  const plan = setAside(records, today)
  const shown = new Set(plan.dues.map(({ bill }) => bill.id))
  const ended = records.recurring.filter((bill) => bill.deletedAt === null && !shown.has(bill.id))
  const close = () => setOpenSheet(null)
  const onPaid = (id: string) => {
    setPaid(id)
    setSaved({ id })
  }
  const add = () => setOpen({ kind: 'edit', bill: null })
  const rows = rowsOf(plan.dues, today)

  return (
    <>
      <PageTitle title="Bills" />
      {shown.size + ended.length === 0 ? (
        <Empty icon={Repeat} action={{ label: 'Add a bill', onClick: add }}>
          Add what you pay again and again, such as subscriptions or car tax, to see what to set
          aside each month.
        </Empty>
      ) : (
        <>
          <SetAsideCard plan={plan} today={today} />
          {rows.length > 0 && (
            <section>
              <h2>Coming up</h2>
              <ul className="bills">
                {rows.map((row, index) => (
                  <DueRow
                    key={`${row.due.bill.id} ${row.due.due}`}
                    {...row}
                    // On the bill's first row only, when it has another one missed.
                    paid={
                      paid === row.due.bill.id &&
                      rows.findIndex(({ due }) => due.bill.id === paid) === index
                    }
                    today={today}
                    onEdit={() => setOpen({ kind: 'edit', bill: row.due.bill })}
                    onPay={() => setOpen({ kind: 'pay', due: row.due })}
                  />
                ))}
              </ul>
            </section>
          )}
          <AddToList label="Add a bill" onClick={add} />
          {ended.length > 0 && (
            <section>
              <h2>Ended</h2>
              <ul className="bills">
                {ended.map((bill) => (
                  <li key={bill.id} data-entry={bill.id}>
                    <button
                      type="button"
                      className="row"
                      onClick={() => setOpen({ kind: 'edit', bill })}
                    >
                      <ListText
                        name={bill.name}
                        detail={
                          [
                            paid === bill.id && 'Paid.',
                            bill.endDate && endText(bill.endDate, today),
                          ]
                            .filter(Boolean)
                            .join(' ') || undefined
                        }
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {open?.kind === 'edit' && (
        <RecurringForm
          bill={open.bill}
          payments={records.payments}
          dues={plan.dues.filter(({ bill }) => bill.id === open.bill?.id)}
          today={today}
          onPay={(due) => setOpen({ kind: 'pay', due })}
          onPayment={(payment) => setOpen({ kind: 'payment', payment })}
          onSaved={(id) => setSaved({ id })}
          onClose={close}
        />
      )}
      {open?.kind === 'pay' && (
        <PayForm
          paying={open.due}
          records={records}
          today={today}
          onPaid={onPaid}
          onClose={close}
        />
      )}
      {open?.kind === 'payment' && (
        <PayForm paying={open.payment} records={records} today={today} onClose={close} />
      )}
    </>
  )
}

function DueRow(
  props: Row & { paid: boolean; today: string; onEdit: () => void; onPay: () => void },
) {
  const { due, payable, note, paid, today } = props
  const { bill, price, everyMonths } = due
  return (
    <li className="due" data-entry={bill.id}>
      <button type="button" className="row" onClick={props.onEdit}>
        <ListText name={bill.name} detail={dueText(due, paid, today)} />
        <span className="amount" style={fitted(formatDigits(price))}>
          {formatDigits(price)}
          <small>{oftenLabel(everyMonths).toLowerCase()}</small>
        </span>
        {note && <small className="note">{noteText(note, today)}</small>}
      </button>
      {payable && (
        <button
          type="button"
          className="chip"
          aria-label={`Pay ${bill.name}`}
          onClick={props.onPay}
        >
          Pay
        </button>
      )}
    </li>
  )
}

/** Keeps a day and its month together where a line breaks, as a very large price makes it do. */
const unbroken = (day: string) => day.replace(' ', '\u00a0')

function dueText(due: Due, paid: boolean, today: string) {
  const day = unbroken(due.due === today ? 'today' : dueDay(due.due, today))
  if (due.overdue) {
    return (
      <span className="negative">
        {paid ? `Paid. Next missed, due ${day}` : `Missed, due ${day}`}
      </span>
    )
  }
  if (paid) return `Paid. Next due ${day}`
  return `Due ${day}`
}

function noteText(note: RowNote, today: string) {
  if (note.kind === 'nothing') return 'Nothing to set aside this month'
  if (note.kind === 'later') {
    return `Set aside from ${periodShort(periodOf(note.from), today)}`
  }
  const ask = `Set\u00a0aside\u00a0${formatDigits(note.ask)}`
  return note.usual ? `${ask}, usually\u00a0${formatDigits(note.usual)}` : ask
}
