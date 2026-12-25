import { useEffect, useEffectEvent, useRef, type ReactNode } from 'react'
import { formatDigits, type Money } from '../domain/money.ts'
import { fitted } from './format.ts'
import { ListText } from './ListText.tsx'
import { swipeLeft } from './swipeLeft.ts'

/**
 * A row of a bill, which opens it, and pays it when swiped to the left. A bar at its end marks one to
 * pay now, and grows into Pay under the finger.
 */
export function BillRow(props: {
  /** What to find the row by, to bring it into sight. */
  entry: string
  name: string
  detail?: ReactNode
  figure: Money
  /** The percentage that the figure includes, beside it. */
  buffer?: number
  /** The widest figure among those with a buffer, so that their percentages line up. */
  widest?: string
  /** Below the figure: the time it is for, or that it is left to pay. */
  period?: string
  /** Missed, or due this month. */
  payNow: boolean
  onOpen: () => void
  onPay: () => void
}) {
  const { name, detail, buffer, widest = '', period, payNow } = props
  const figure = formatDigits(props.figure)
  // Those that line up also get smaller together.
  const room = buffer && widest.length > figure.length ? widest : figure
  const row = useRef<HTMLLIElement>(null)
  const swiped = useEffectEvent(() => props.onPay())
  useEffect(() => (row.current ? swipeLeft(row.current, () => swiped()) : undefined), [])
  return (
    <li ref={row} className={payNow ? 'due pay-now' : 'due'} data-entry={props.entry}>
      <button type="button" className="row" onClick={props.onOpen}>
        <ListText name={name} detail={detail} />
        <span className="amount" style={fitted(room)}>
          {buffer ? (
            <span className="with-buffer">
              <span className="buffer">+{buffer}%</span>
              <span className="lined-up" data-widest={widest}>
                {figure}
              </span>
            </span>
          ) : (
            figure
          )}
          {period && <small>{period}</small>}
        </span>
      </button>
      <span className="pay-bar" aria-hidden="true">
        <span>Pay</span>
      </span>
    </li>
  )
}
