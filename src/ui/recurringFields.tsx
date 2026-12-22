import { useState } from 'react'
import { withBuffer } from '../domain/buffer.ts'
import { formatDigits, type Money } from '../domain/money.ts'
import { Field } from './fields.tsx'
import { percentText } from './format.ts'
import { parsePercent } from './formInput.ts'

/** How many months a payment covers: one period or more, such as a year at once. */
export function CoversField(props: {
  choices: readonly number[]
  value: number
  onChange: (months: number) => void
}) {
  return (
    <Field label="Pays for">
      <select
        name="months"
        value={props.value}
        onChange={(event) => props.onChange(Number(event.target.value))}
      >
        {props.choices.map((count) => (
          <option key={count} value={count}>
            {count === 1 ? '1 month' : `${count} months`}
          </option>
        ))}
      </select>
    </Field>
  )
}

/** A buffer to type. */
export function PercentField(props: {
  label: string
  name: string
  hint?: string | undefined
  start: string
  required?: boolean
  /** Puts the cursor in it once it shows, or once its sheet opens, clear of Save below it. */
  focused?: boolean
  onType?: (typed: string) => void
}) {
  return (
    <Field label={props.label} hint={props.hint}>
      <input
        name={props.name}
        className="above-save"
        autoFocus={props.focused}
        data-start={props.focused || undefined}
        inputMode="numeric"
        required={props.required}
        defaultValue={props.start}
        onChange={(event) => props.onType?.(event.target.value)}
      />
    </Field>
  )
}

/** Whether a bill follows the default buffer, has none, or has its own. */
type Kind = 'default' | 'none' | 'own'

/** The buffer of one bill, and what it comes to at the price in the form. */
export function BufferField(props: {
  /** Null follows the default one. */
  buffer: number | null
  byDefault: number
  price: Money | null
}) {
  const { buffer, byDefault, price } = props
  const start = buffer === null ? 'default' : buffer === 0 ? 'none' : 'own'
  const [kind, setKind] = useState<Kind>(start)
  const [chosen, setChosen] = useState(false)
  const [typed, setTyped] = useState(buffer ? String(buffer) : '')
  const percent = kind === 'default' ? byDefault : kind === 'own' ? parsePercent(typed) : 0
  const hint =
    percent && price ? `Saves ${formatDigits(withBuffer(price, percent))} for it.` : undefined
  return (
    <>
      <Field label="Buffer" hint={kind === 'own' ? undefined : hint}>
        <select
          name="bufferKind"
          value={kind}
          onChange={(event) => {
            setKind(event.target.value as Kind)
            setChosen(true)
          }}
        >
          <option value="default">Default ({percentText(byDefault).toLowerCase()})</option>
          <option value="none">None</option>
          <option value="own">Its own</option>
        </select>
      </Field>
      {kind === 'own' && (
        <PercentField
          label="Percent on top of the price"
          name="buffer"
          hint={hint}
          start={typed}
          required
          focused={chosen}
          onType={setTyped}
        />
      )}
    </>
  )
}
