import { useState } from 'react'
import { owedInAll, type Missed } from '../domain/missed.ts'
import { formatDigits } from '../domain/money.ts'
import type { Payment, Recurring } from '../domain/records.ts'
import { BillRow } from './BillRow.tsx'
import { missedDay } from './format.ts'

/** Bills in sight before Show all. */
const SHOWN = 3

/** The bills with a due date that has passed, each with what is owed on it. */
export function MissedCard(props: {
  missed: readonly Missed[]
  /** The payment just made, whose bill stays in sight while more of it is missed. */
  paid: Payment | null
  today: string
  onPay: (bill: Recurring) => void
}) {
  const { missed, paid, today } = props
  const [all, setAll] = useState(false)
  // Paid in part, a bill moves down, as its oldest due date is a later one. It stays in sight.
  if (!all && missed.findIndex(({ bill }) => bill.id === paid?.billId) >= SHOWN) setAll(true)
  return (
    <section>
      <div className="missed-head">
        <h2 className="negative">Missed</h2>
        {missed.length > 1 && <small>{formatDigits(owedInAll(missed))} in all</small>}
      </div>
      <ul className="bills">
        {(all ? missed : missed.slice(0, SHOWN)).map((one) => (
          <BillRow
            key={one.bill.id}
            entry={one.bill.id === paid?.billId ? paid.id : one.bill.id}
            name={one.bill.name}
            detail={sinceText(one, today)}
            figure={one.owed}
            period="left to pay"
            payNow
            // What was missed is there to be paid, and Amount in Edit is the price.
            onOpen={() => props.onPay(one.bill)}
            onPay={() => props.onPay(one.bill)}
          />
        ))}
      </ul>
      {!all && missed.length > SHOWN && (
        <button type="button" className="chip" onClick={() => setAll(true)}>
          Show all {missed.length}
        </button>
      )}
    </section>
  )
}

function sinceText({ dues }: Missed, today: string) {
  const day = missedDay(dues[0]?.due ?? today, today)
  return dues.length > 1 ? `${dues.length} payments since ${day}` : `Due ${day}`
}
