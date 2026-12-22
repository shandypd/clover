import { useLiveQuery } from 'dexie-react-hooks'
import { Repeat } from 'lucide-react'
import { useEffect, useState } from 'react'
import { db, readRecords } from '../data/db.ts'
import { defaultBuffer } from '../domain/buffer.ts'
import { rowsOf, type Row, type RowNote } from '../domain/dueRows.ts'
import { missedOf, toPay, type ToPay } from '../domain/missed.ts'
import { formatDigits } from '../domain/money.ts'
import { periodOf } from '../domain/period.ts'
import type { Payment, Recurring } from '../domain/records.ts'
import { setAside } from '../domain/recurring.ts'
import { BillRow } from './BillRow.tsx'
import { dueDay, endText, oftenLabel, periodShort, unbroken } from './format.ts'
import { ListText } from './ListText.tsx'
import { MissedCard } from './MissedCard.tsx'
import { whenFound } from './motion.ts'
import { AddToList, Empty, Loading } from './PageStates.tsx'
import { PayForm } from './PayForm.tsx'
import { RecurringForm } from './RecurringForm.tsx'
import { SetAsideCard } from './SetAsideCard.tsx'

type Open =
  | { kind: 'edit'; bill: Recurring | null }
  | { kind: 'pay'; paying: ToPay }
  | { kind: 'payment'; payment: Payment }
  | null

/** Bills that come back, and what to set aside for them each month. */
export function BillsView({ today }: { today: string }) {
  const [open, setOpenSheet] = useState<Open>(null)
  /** A bill just saved, or its new payment, to bring its row into sight. Each time a new one. */
  const [saved, setSaved] = useState<{ id: string } | null>(null)
  /** The id of a payment just made. The row of its bill says so until something else is opened. */
  const [paidId, setPaidId] = useState<string | null>(null)
  const records = useLiveQuery(() => readRecords(db))
  useEffect(() => {
    if (!saved) return
    const find = () => document.querySelector(`[data-entry="${saved.id}"]`)
    return whenFound(find, (row) => void row.scrollIntoView({ block: 'nearest' }))
  }, [saved])
  const setOpen = (next: Open) => {
    setPaidId(null)
    setOpenSheet(next)
  }
  if (!records) return <Loading />

  const plan = setAside(records, today)
  const shown = new Set(plan.dues.map(({ bill }) => bill.id))
  const ended = records.recurring.filter((bill) => bill.deletedAt === null && !shown.has(bill.id))
  const close = () => setOpenSheet(null)
  // Once it is read back, so that a row says so only when its figures count it too.
  const paid = records.payments.find(({ id }) => id === paidId) ?? null
  const paidOf = (billId: string) => (paid?.billId === billId ? paid : null)
  const onPaid = (id: string) => {
    setPaidId(id)
    setSaved({ id })
  }
  const add = () => setOpen({ kind: 'edit', bill: null })
  const edit = (bill: Recurring) => setOpen({ kind: 'edit', bill })
  const duesOf = (bill: Recurring | null) => plan.dues.filter((due) => due.bill.id === bill?.id)
  const pay = (bill: Recurring) => {
    const paying = toPay(duesOf(bill))
    if (paying) setOpen({ kind: 'pay', paying })
  }
  const rows = rowsOf(plan.dues, today)
  const missed = missedOf(plan.dues)
  const widest = longest(rows.filter(({ due }) => due.buffer > 0))

  return (
    <>
      {shown.size + ended.length === 0 ? (
        <Empty icon={Repeat} action={{ label: 'Add a bill', onClick: add }}>
          Add what you pay again and again, such as subscriptions or car tax, to see what to set
          aside each month.
        </Empty>
      ) : (
        <>
          <SetAsideCard plan={plan} />
          {missed.length > 0 && (
            <MissedCard missed={missed} paid={paid} today={today} onEdit={edit} onPay={pay} />
          )}
          {rows.length > 0 && (
            <section>
              <h2>Coming up</h2>
              <ul className="bills">
                {rows.map((row) => (
                  <DueRow
                    key={row.due.bill.id}
                    {...row}
                    widest={widest}
                    // While more of it is missed, its row above says so.
                    paid={
                      missed.some(({ bill }) => bill.id === row.due.bill.id)
                        ? null
                        : paidOf(row.due.bill.id)
                    }
                    today={today}
                    onEdit={() => edit(row.due.bill)}
                    onPay={() => pay(row.due.bill)}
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
                  <li key={bill.id} data-entry={paidOf(bill.id)?.id ?? bill.id}>
                    <button type="button" className="row" onClick={() => edit(bill)}>
                      <ListText
                        name={bill.name}
                        detail={
                          [paidOf(bill.id) && 'Paid.', bill.endDate && endText(bill.endDate, today)]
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
          dues={duesOf(open.bill)}
          defaultBuffer={defaultBuffer(records.settings)}
          today={today}
          onPay={() => open.bill && pay(open.bill)}
          onPayment={(payment) => setOpen({ kind: 'payment', payment })}
          onSaved={(id) => setSaved({ id })}
          onClose={close}
        />
      )}
      {open?.kind === 'pay' && (
        <PayForm
          paying={open.paying}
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

/** As long as 10.000.000. A longer one would leave the other rows too little room for their names. */
const LINED_UP = 10

/** The longest price among some rows, as it is shown, to line up the others with. */
const longest = (rows: readonly Row[]) =>
  rows
    .map(({ due }) => formatDigits(due.price))
    .filter((price) => price.length <= LINED_UP)
    .reduce((most, price) => (price.length > most.length ? price : most), '')

function DueRow(
  props: Row & {
    widest: string
    paid: Payment | null
    today: string
    onEdit: () => void
    onPay: () => void
  },
) {
  const { due, payable, note, paid, today } = props
  const { bill, price, buffer, everyMonths } = due
  const day = unbroken(due.due === today ? 'today' : dueDay(due.due, today))
  return (
    <BillRow
      entry={paid?.id ?? bill.id}
      name={bill.name}
      detail={paid ? `Paid. Next due ${day}` : `Due ${day}`}
      figure={price}
      buffer={buffer}
      widest={props.widest}
      often={oftenLabel(everyMonths).toLowerCase()}
      note={note && noteText(note, today)}
      onEdit={props.onEdit}
      onPay={payable ? props.onPay : undefined}
    />
  )
}

function noteText(note: RowNote, today: string) {
  if (note.kind === 'nothing') return 'Nothing to set aside this month'
  if (note.kind === 'later') {
    return `Set aside from ${periodShort(periodOf(note.from), today)}`
  }
  const ask = `Set\u00a0aside ${formatDigits(note.ask)}`
  return note.usual ? `${ask}, usually\u00a0${formatDigits(note.usual)}` : ask
}
