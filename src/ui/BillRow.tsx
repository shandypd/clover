import type { ReactNode } from 'react'
import { formatDigits, type Money } from '../domain/money.ts'
import { fitted } from './format.ts'
import { ListText } from './ListText.tsx'

/** A row of a bill, which opens it, with Pay beside it only where it is needed now. */
export function BillRow(props: {
  /** What to find the row by, to bring it into sight. */
  entry: string
  name: string
  detail?: ReactNode
  figure: Money
  /** Below the figure. */
  often?: string
  /** Across the row, below the name and the figure. */
  note?: string | null
  onEdit: () => void
  onPay?: (() => void) | undefined
}) {
  const { name, detail, often, note, onPay } = props
  const figure = formatDigits(props.figure)
  return (
    <li className="due" data-entry={props.entry}>
      <button type="button" className="row" onClick={props.onEdit}>
        <ListText name={name} detail={detail} />
        <span className="amount" style={fitted(figure)}>
          {figure}
          {often && <small>{often}</small>}
        </span>
        {note && <small className="note">{note}</small>}
      </button>
      {onPay && (
        <button type="button" className="chip" aria-label={`Pay ${name}`} onClick={onPay}>
          Pay
        </button>
      )}
    </li>
  )
}
