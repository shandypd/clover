import { Check, ChevronDown } from 'lucide-react'
import { useRef } from 'react'

/** The months to show every amount for, or null for each as it is billed. */
export type Per = 1 | 12 | null

/** What the amounts of Coming up are for, and whether they include each bill's buffer. */
export interface Shown {
  readonly per: Per
  readonly buffered: boolean
}

const CHOICES: readonly { per: Per; label: string }[] = [
  { per: null, label: 'As billed' },
  { per: 1, label: 'Per month' },
  { per: 12, label: 'Per year' },
]

/**
 * A quiet menu beside a heading, to compare bills that come at different times, with or without their
 * buffer. A dialog, so that a tap beside it only closes it, and Android's back does too.
 */
export function AmountsMenu(props: {
  per: Per
  onPer: (per: Per) => void
  /** Whether the amounts include the buffer, or null when no bill has one. */
  buffered: boolean | null
  onBuffered: (buffered: boolean) => void
}) {
  const { per, buffered } = props
  const menu = useRef<HTMLDialogElement>(null)
  const chosen = CHOICES.find((choice) => choice.per === per)?.label
  const label = buffered ? `${chosen} + buffer` : chosen
  return (
    <>
      <button
        type="button"
        className="amounts-button"
        aria-label={`Show amounts: ${label}`}
        aria-haspopup="dialog"
        onClick={() => menu.current?.showModal()}
      >
        {label}
        <ChevronDown aria-hidden="true" />
      </button>
      <dialog ref={menu} className="amounts-menu" aria-label="Show amounts" closedby="any">
        {CHOICES.map((choice) => (
          <Choice
            key={choice.label}
            label={choice.label}
            chosen={choice.per === per}
            onChoose={() => {
              props.onPer(choice.per)
              menu.current?.close()
            }}
          />
        ))}
        {buffered !== null && (
          <>
            <hr />
            {/* Stays open, to see what it changes and to change it back. */}
            <Choice
              label="Include buffer"
              chosen={buffered}
              onChoose={() => props.onBuffered(!buffered)}
            />
          </>
        )}
      </dialog>
    </>
  )
}

function Choice(props: { label: string; chosen: boolean; onChoose: () => void }) {
  return (
    <button type="button" aria-pressed={props.chosen} onClick={props.onChoose}>
      <Check aria-hidden="true" />
      {props.label}
    </button>
  )
}
