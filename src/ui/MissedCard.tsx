import { useState } from 'react'
import { owedInAll, type Missed } from '../domain/missed.ts'
import { formatDigits } from '../domain/money.ts'
import type { Payment, Recurring } from '../domain/records.ts'
import { BillRow } from './BillRow.tsx'
import { missedDay, oftenLabel } from './format.ts'

/** Bills in sight before Show all. */
const SHOWN = 3

/** The bills with a due date that has passed, each with what is owed on it. */
export function MissedCard(props: {
  missed: readonly Missed[]
  /** The payment just made. Its bill says so while more of it is missed. */
  paid: Payment | null
  today: string
  onEdit: (bill: Recurring) => void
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
            detail={sinceText(one, one.bill.id === paid?.billId, today)}
            figure={one.owed}
            often={whatFor(one)}
            payNow
            onEdit={() => props.onEdit(one.bill)}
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

function sinceText({ dues }: Missed, paid: boolean, today: string) {
  const day = missedDay(dues[0]?.due ?? today, today)
  if (paid) return `Paid. Rest ${dues.length > 1 ? 'since' : 'due'} ${day}`
  return `${dues.length > 1 ? 'Since' : 'Due'} ${day}`
}

/** What the figure is for: how often the bill comes, as in Coming up, or how many payments. */
const whatFor = ({ dues }: Missed) =>
  dues.length > 1 ? `${dues.length} payments` : oftenLabel(dues[0]?.everyMonths ?? 1).toLowerCase()
