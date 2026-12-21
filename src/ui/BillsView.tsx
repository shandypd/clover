import { useLiveQuery } from 'dexie-react-hooks'
import { Repeat } from 'lucide-react'
import { useEffect, useState } from 'react'
import { db, readRecords } from '../data/db.ts'
import { rowsOf, type Row } from '../domain/dueRows.ts'
import { formatDigits, formatMoney } from '../domain/money.ts'
import type { Payment, Recurring } from '../domain/records.ts'
import { setAside, type Due } from '../domain/recurring.ts'
import { dueDay } from './format.ts'
import { Hero } from './Hero.tsx'
import { ListText } from './ListText.tsx'
import { whenFound } from './motion.ts'
import { PageTitle } from './PageHead.tsx'
import { AddToList, Empty, Loading } from './PageStates.tsx'
import { PayForm } from './PayForm.tsx'
import { RecurringForm } from './RecurringForm.tsx'

type Open =
  | { kind: 'edit'; bill: Recurring | null }
  | { kind: 'pay'; due: Due }
  | { kind: 'payment'; payment: Payment }
  | null

/** Bills that come back, and what to set aside for them each month. */
export function BillsView({ today }: { today: string }) {
  const [open, setOpen] = useState<Open>(null)
  /** A bill just added, to bring into sight once its row is there. */
  const [added, setAdded] = useState<string | null>(null)
  const records = useLiveQuery(() => readRecords(db))
  useEffect(() => {
    if (!added) return
    const find = () => document.querySelector(`[data-entry="${added}"]`)
    return whenFound(find, (row) => void row.scrollIntoView({ block: 'nearest' }))
  }, [added])
  if (!records) return <Loading />

  const plan = setAside(records, today)
  const shown = new Set(plan.dues.map(({ bill }) => bill.id))
  const ended = records.recurring.filter((bill) => bill.deletedAt === null && !shown.has(bill.id))
  const close = () => setOpen(null)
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
          <Hero
            main={{ label: 'Set aside each month', value: formatMoney(plan.usual) }}
            stats={[{ label: 'Should have by now', value: formatDigits(plan.target) }]}
          />
          {rows.length > 0 && (
            <section>
              <h2>Coming up</h2>
              <ul className="bills">
                {rows.map((row) => (
                  <DueRow
                    key={`${row.due.bill.id} ${row.due.due}`}
                    {...row}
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
                        detail={bill.endDate ? `Ended ${dueDay(bill.endDate, today)}` : undefined}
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
          onSaved={(id) => setAdded(id)}
          onClose={close}
        />
      )}
      {open?.kind === 'pay' && (
        <PayForm paying={open.due} records={records} today={today} onClose={close} />
      )}
      {open?.kind === 'payment' && (
        <PayForm paying={open.payment} records={records} today={today} onClose={close} />
      )}
    </>
  )
}

function DueRow(props: Row & { today: string; onEdit: () => void; onPay: () => void }) {
  const { due, payable, today } = props
  const { bill, price } = due
  return (
    <li className="due" data-entry={bill.id}>
      <button type="button" className="row" onClick={props.onEdit}>
        <ListText
          name={bill.name}
          detail={due.due === today ? 'Due today' : `Due ${dueDay(due.due, today)}`}
        />
        <span className="amount">
          {formatDigits(price)}
          {due.overdue && <small className="negative">Missed</small>}
        </span>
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
