import { useLiveQuery } from 'dexie-react-hooks'
import { Repeat } from 'lucide-react'
import { useEffect, useState } from 'react'
import { db, readRecords } from '../data/db.ts'
import { bufferOf, defaultBuffer, withBuffer } from '../domain/buffer.ts'
import { rowsOf, type Row } from '../domain/dueRows.ts'
import { booksOf, costOf, setAside, type Books, type Due } from '../domain/dues.ts'
import { missedOf } from '../domain/missed.ts'
import { formatDigits, type Money } from '../domain/money.ts'
import type { Bill, Payment, RecordSet } from '../domain/records.ts'
import { AmountsMenu, type Per, type Shown } from './AmountsMenu.tsx'
import { BillRow } from './BillRow.tsx'
import { BillSheet, type BillTab } from './BillSheet.tsx'
import { dueDay, endText, missedDay, perText, unbroken } from './format.ts'
import { LeftForm } from './LeftForm.tsx'
import { ListText } from './ListText.tsx'
import { MissedCard } from './MissedCard.tsx'
import { Modal } from './Modal.tsx'
import { whenFound } from './motion.ts'
import { notify } from './notify.ts'
import { AddToList, Empty, Loading } from './PageStates.tsx'
import { paidNotice, standing } from './paidNotice.ts'
import { PayForm } from './PayForm.tsx'
import { RecurringForm } from './RecurringForm.tsx'
import { SetAsideCard } from './SetAsideCard.tsx'
import { TopUpForm } from './TopUpForm.tsx'

type Open =
  | { kind: 'add' }
  /** The bill as it was then, since what to pay changes as soon as it is paid. */
  | { kind: 'bill'; books: Books; dues: readonly Due[]; tab: BillTab; round: number }
  | null

/** What is on top of the sheet of a bill. */
type OnTop = { kind: 'payment'; payment: Payment } | { kind: 'left' } | null

/** A bill and what is unpaid of it. */
const openedBill = (records: RecordSet, bill: Bill, today: string) => ({
  books: booksOf(records, bill, today),
  dues: setAside(records, today).dues.filter((due) => due.bill.id === bill.id),
})

/** Bills that come back, and what to set aside for them each month. */
export function BillsView(props: {
  today: string
  /** Kept by the app, so that a visit to Settings does not lose it. */
  shown: Shown
  onShown: (shown: Shown) => void
}) {
  const { today, onShown } = props
  const { per, buffered } = props.shown
  const [open, setOpenSheet] = useState<Open>(null)
  /** A payment, or what is left to pay, to correct on top of the sheet of its bill. */
  const [onTop, setOnTop] = useState<OnTop>(null)
  /** A bill just saved, or its new payment, to bring its row into sight. Each time a new one. */
  const [saved, setSaved] = useState<{ id: string } | null>(null)
  /** The id of a payment just made, to find the row of its bill by once that counts it. */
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
  const ended = records.bills.filter((bill) => bill.deletedAt === null && !shown.has(bill.id))
  const close = () => setOpenSheet(null)
  // Once it is read back, as its row may move then.
  const paid = records.payments.find(({ id }) => id === paidId) ?? null
  const paidOf = (billId: string) => (paid?.billId === billId ? paid : null)
  const onPaid = (id: string) => {
    setPaidId(id)
    setSaved({ id })
    void readRecords(db).then((now) => notify(...paidNotice(now, id, today)))
  }
  const onCorrected = (title: string, billId: string) =>
    void readRecords(db).then((now) => notify(title, standing(now, billId, today)))
  const onBillSaved = (id: string, done: 'added' | 'saved') => {
    setSaved({ id })
    void readRecords(db).then(({ bills }) =>
      notify(`${bills.find((bill) => bill.id === id)?.name ?? 'Bill'} ${done}`),
    )
  }
  const add = () => setOpen({ kind: 'add' })
  const openOn = (tab: BillTab) => (bill: Bill) =>
    setOpen({ kind: 'bill', ...openedBill(records, bill, today), tab, round: 0 })
  const [pay, edit] = [openOn('pay'), openOn('edit')]
  /** The sheet of the bill below starts again, with what was typed there dropped. */
  const correct = (next: OnTop) => {
    setOpenSheet((now) => (now?.kind === 'bill' ? { ...now, round: now.round + 1 } : now))
    setOnTop(next)
  }
  /** Read again first, as the page may not have what was just saved yet. */
  const corrected = async (billId: string) => {
    const now = await readRecords(db)
    const bill = now.bills.find(({ id }) => id === billId)
    setOpenSheet((sheet) =>
      sheet?.kind === 'bill' && bill
        ? { ...sheet, ...openedBill(now, bill, today), round: sheet.round + 1 }
        : sheet,
    )
    setOnTop(null)
  }
  const rows = rowsOf(plan.dues, today)
  const missed = missedOf(plan.dues)
  const withBuffers = rows.filter(({ due }) => due.buffer > 0)
  // The percentages show beside the amounts that include them.
  const widest = buffered ? longest(withBuffers, per) : ''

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
            <MissedCard missed={missed} paid={paid} today={today} onPay={pay} />
          )}
          {rows.length > 0 && (
            <section>
              <div className="coming-head">
                <h2>Coming up</h2>
                <AmountsMenu
                  per={per}
                  onPer={(next) => onShown({ per: next, buffered })}
                  buffered={withBuffers.length > 0 ? buffered : null}
                  onBuffered={(next) => onShown({ per, buffered: next })}
                />
              </div>
              <ul className="bills">
                {rows.map((row) => (
                  <DueRow
                    key={row.due.bill.id}
                    {...row}
                    per={per}
                    buffered={buffered}
                    widest={widest}
                    // While more of it is missed, its row above is the one to find.
                    entry={
                      (missed.some(({ bill }) => bill.id === row.due.bill.id)
                        ? null
                        : paidOf(row.due.bill.id)?.id) ?? row.due.bill.id
                    }
                    missed={missed.find(({ bill }) => bill.id === row.due.bill.id)?.dues ?? []}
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
                        detail={bill.endDate && endText(bill.endDate, today)}
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {open?.kind === 'add' && (
        <Modal labelledBy="add-title" onClose={close}>
          <h2 id="add-title">Add a bill</h2>
          <RecurringForm
            titleId="add-title"
            books={null}
            dues={[]}
            defaultBuffer={defaultBuffer(records.settings)}
            today={today}
            onSaved={(id) => onBillSaved(id, 'added')}
            onClose={close}
          />
        </Modal>
      )}
      {open?.kind === 'bill' && (
        <BillSheet
          {...open}
          settings={records.settings}
          today={today}
          onPaid={onPaid}
          onPayment={(payment) => correct({ kind: 'payment', payment })}
          onLeft={() => correct({ kind: 'left' })}
          onSaved={(id) => onBillSaved(id, 'saved')}
          onDeleted={() => notify(`${open.books.bill.name} deleted`)}
          onClose={close}
        />
      )}
      {open?.kind === 'bill' && onTop && (
        <CorrectSheet
          onTop={onTop}
          books={open.books}
          buffer={bufferOf(open.books.bill, records.settings)}
          today={today}
          onDone={(title) => onCorrected(title, open.books.bill.id)}
          onClose={() => void corrected(open.books.bill.id)}
        />
      )}
    </>
  )
}

/** A payment, or what is left to pay, to correct. Closing it goes back to its bill. */
function CorrectSheet(props: {
  onTop: NonNullable<OnTop>
  books: Books
  buffer: number
  today: string
  /** Called with what was done, just before it closes. */
  onDone: (title: string) => void
  onClose: () => void
}) {
  const { onTop, books, buffer, today, onDone, onClose } = props
  const shared = { titleId: 'correct-title', books, today, onClose }
  if (onTop.kind === 'left') {
    return (
      <Modal labelledBy="correct-title" onClose={onClose}>
        <h2 id="correct-title">What is left of {books.bill.name}</h2>
        <LeftForm {...shared} onSaved={() => onDone('Left to pay saved')} />
      </Modal>
    )
  }
  const { payment } = onTop
  const form = {
    ...{ ...shared, saved: payment },
    onSaved: () => onDone('Payment saved'),
    onDeleted: () => onDone('Payment deleted'),
  }
  return (
    <Modal labelledBy="correct-title" onClose={onClose}>
      <h2 id="correct-title">Payment of {books.bill.name}</h2>
      {payment.towardsMissed ? <TopUpForm {...form} /> : <PayForm {...form} buffer={buffer} />}
    </Modal>
  )
}

/** The price of a due date, or what it comes to over some months, on average. */
function amountPer({ price, everyMonths, buffer }: Due, per: Per, buffered: boolean): Money {
  const amount = buffered ? withBuffer(price, buffer) : price
  return per === null ? amount : costOf({ amount, everyMonths }, per)
}

/** As long as 10.000.000. A longer one would leave the other rows too little room for their names. */
const LINED_UP = 10

/** The longest amount among some rows, with their buffer, to line up the others with. */
const longest = (rows: readonly Row[], per: Per) =>
  rows
    .map(({ due }) => formatDigits(amountPer(due, per, true)))
    .filter((amount) => amount.length <= LINED_UP)
    .reduce((most, amount) => (amount.length > most.length ? amount : most), '')

function DueRow(
  props: Row & {
    per: Per
    buffered: boolean
    widest: string
    entry: string
    /** What was missed of it, which has a row of its own. */
    missed: readonly Due[]
    today: string
    onEdit: () => void
    onPay: () => void
  },
) {
  const { due, payNow, per, buffered, today } = props
  const { bill, buffer, everyMonths } = due
  const shown = unbroken(dueDay(due.due, today))
  // A yearly bill can be missed on the same day of another year.
  const isTwice = props.missed.some((one) => missedDay(one.due, today) === shown)
  const day = due.due === today ? 'today' : isTwice ? `${shown} ${due.due.slice(0, 4)}` : shown
  return (
    <BillRow
      entry={props.entry}
      name={bill.name}
      detail={`Due ${day}`}
      figure={amountPer(due, per, buffered)}
      buffer={buffered ? buffer : 0}
      widest={props.widest}
      period={perText(per ?? everyMonths)}
      payNow={payNow}
      onOpen={props.onEdit}
      onPay={props.onPay}
    />
  )
}
