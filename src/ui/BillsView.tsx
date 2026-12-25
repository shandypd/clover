import { useLiveQuery } from 'dexie-react-hooks'
import { Repeat } from 'lucide-react'
import { useEffect, useState } from 'react'
import { db, readRecords } from '../data/db.ts'
import { defaultBuffer, withBuffer } from '../domain/buffer.ts'
import { rowsOf, type Row } from '../domain/dueRows.ts'
import { missedOf, missedWithout, toPay, type ToPay } from '../domain/missed.ts'
import { formatDigits, type Money } from '../domain/money.ts'
import type { Payment, Recurring } from '../domain/records.ts'
import { costOf, setAside, type Due } from '../domain/recurring.ts'
import { isTopUp } from '../domain/topUps.ts'
import { AmountsMenu, type Per, type Shown } from './AmountsMenu.tsx'
import { BillRow } from './BillRow.tsx'
import { BillSheet, type BillTab } from './BillSheet.tsx'
import { dueDay, endText, perText, unbroken } from './format.ts'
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
  /** With what to pay as it was then, since that changes as soon as it is paid. */
  | { kind: 'bill'; bill: Recurring; paying: ToPay | null; tab: BillTab; round: number }
  | null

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
  /** A payment to correct, on top of the sheet of its bill. */
  const [correcting, setCorrecting] = useState<Payment | null>(null)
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
  const ended = records.recurring.filter((bill) => bill.deletedAt === null && !shown.has(bill.id))
  const close = () => setOpenSheet(null)
  // Once it is read back, as its row may move then.
  const paid = records.payments.find(({ id }) => id === paidId) ?? null
  const paidOf = (billId: string) => (paid?.billId === billId ? paid : null)
  const onPaid = (id: string) => {
    setPaidId(id)
    setSaved({ id })
    void readRecords(db).then((now) => notify(...paidNotice(now, id, today)))
  }
  const onCorrected = (title: string, { billId }: Payment) =>
    void readRecords(db).then((now) => notify(title, standing(now, billId, today)))
  const onBillSaved = (id: string, done: 'added' | 'saved') => {
    setSaved({ id })
    void readRecords(db).then(({ recurring }) =>
      notify(`${recurring.find((bill) => bill.id === id)?.name ?? 'Bill'} ${done}`),
    )
  }
  const add = () => setOpen({ kind: 'add' })
  const duesOf = (bill: Recurring) => plan.dues.filter((due) => due.bill.id === bill.id)
  const openOn = (tab: BillTab) => (bill: Recurring) =>
    setOpen({ kind: 'bill', bill, paying: toPay(duesOf(bill)), tab, round: 0 })
  const [pay, edit] = [openOn('pay'), openOn('edit')]
  /** The sheet of the bill below starts again, with what was typed there dropped. */
  const restart = (paying: (now: ToPay | null) => ToPay | null) =>
    setOpenSheet((now) =>
      now?.kind === 'bill' ? { ...now, paying: paying(now.paying), round: now.round + 1 } : now,
    )
  const correct = (payment: Payment) => {
    restart((now) => now)
    setCorrecting(payment)
  }
  /** Read again first, as the page may not have what was just saved yet. */
  const corrected = async ({ billId }: Payment) => {
    const { dues } = setAside(await readRecords(db), today)
    restart(() => toPay(dues.filter(({ bill }) => bill.id === billId)))
    setCorrecting(null)
  }
  /** The name it has now, or had when it was paid once the bill is gone. */
  const nameOf = ({ billId, note }: Payment) =>
    records.recurring.find(({ id }) => id === billId)?.name ?? note
  const without = correcting && missedWithout(records, correcting, today)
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
            bill={null}
            payments={records.payments}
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
          records={records}
          dues={duesOf(open.bill)}
          today={today}
          onPaid={onPaid}
          onPayment={correct}
          onSaved={(id) => onBillSaved(id, 'saved')}
          onDeleted={() => notify(`${open.bill.name} deleted`)}
          onClose={close}
        />
      )}
      {correcting && (
        <Modal labelledBy="payment-title" onClose={() => void corrected(correcting)}>
          <h2 id="payment-title">Payment of {nameOf(correcting)}</h2>
          {isTopUp(correcting) ? (
            <TopUpForm
              titleId="payment-title"
              missed={without?.missed ?? null}
              clearable={without?.itsOwn}
              saved={correcting}
              today={today}
              onSaved={() => onCorrected('Payment saved', correcting)}
              onDeleted={() => onCorrected('Payment deleted', correcting)}
              onClose={() => void corrected(correcting)}
            />
          ) : (
            <PayForm
              titleId="payment-title"
              paying={correcting}
              records={records}
              today={today}
              onSaved={() => onCorrected('Payment saved', correcting)}
              onDeleted={() => onCorrected('Payment deleted', correcting)}
              onClose={() => void corrected(correcting)}
            />
          )}
        </Modal>
      )}
    </>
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
    today: string
    onEdit: () => void
    onPay: () => void
  },
) {
  const { due, payNow, per, buffered, today } = props
  const { bill, buffer, everyMonths } = due
  const day = unbroken(due.due === today ? 'today' : dueDay(due.due, today))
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
