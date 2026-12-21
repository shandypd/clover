import { Calendar } from 'lucide-react'
import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { isoDay } from '../domain/period.ts'
import { dayBeforeThis, dueDay } from './format.ts'
import { groupThousands } from './formInput.ts'

export function Field(props: { label: string; hint?: string | undefined; children: ReactNode }) {
  return (
    <label>
      <span>{props.label}</span>
      {props.children}
      {props.hint && <small>{props.hint}</small>}
    </label>
  )
}

/** Why a form was not saved. Scrolled into view, since on a long form it is below the screen. */
export function Errors({ errors }: { errors: readonly string[] }) {
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    // Not returned: newer browsers return a promise here, which React would take for a cleanup.
    void list.current?.scrollIntoView({ block: 'center' })
  }, [errors])
  if (errors.length === 0) return null
  return (
    <ul ref={list} className="errors" role="alert">
      {errors.map((error) => (
        <li key={error}>{error}</li>
      ))}
    </ul>
  )
}

/** An amount in rupiah. It shows its thousands as they are typed, so that a zero too many is seen. */
export function AmountInput(
  props: Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'type' | 'inputMode'> & {
    onValue?: (typed: string) => void
  },
) {
  const { onValue, ...rest } = props
  return (
    <input
      placeholder="Rp"
      {...rest}
      inputMode="numeric"
      onChange={(event) => {
        const input = event.currentTarget
        const { inputType, data } = event.nativeEvent as InputEvent
        // A keyboard's own clipboard puts in many characters at once.
        const pasted =
          inputType === 'insertFromPaste' || (inputType === 'insertText' && (data ?? '').length > 1)
        const shown = groupThousands(input.value, pasted)
        if (shown !== input.value) {
          // The cursor stays before the same digits.
          const after = input.value
            .slice(input.selectionStart ?? undefined)
            .replace(/\D/g, '').length
          input.value = shown
          let at = shown.length
          for (let left = after; left > 0; at--) if (/\d/.test(shown[at - 1] ?? '0')) left--
          // On the far side of a dot from where it deletes, or that would only take the dot.
          const forward = inputType === 'deleteContentForward'
          if (!forward && shown[at - 1] === '.') at--
          if (forward && shown[at] === '.') at++
          input.setSelectionRange(at, at)
        }
        onValue?.(shown)
      }}
    />
  )
}

/**
 * A day, chosen with the phone's own picker. For something that happened, today and yesterday are
 * one tap away, and the picker is behind Other day.
 */
export function DateField(props: {
  label: string
  name: string
  /** Such as 2026-12-17, or nothing. */
  value: string
  onChange?: (day: string) => void
  required?: boolean
  hint?: string
  happened?: boolean
}) {
  const [typed, setTyped] = useState(props.value)
  const day = props.onChange ? props.value : typed
  const change = props.onChange ?? setTyped
  const today = isoDay(new Date())
  const input = (
    <input
      type="date"
      name={props.name}
      aria-label={props.label}
      required={props.required}
      value={day}
      // One already later than today, as after an import, can still be opened and corrected.
      max={props.happened && props.value <= today ? today : undefined}
      onChange={(event) => change(event.target.value)}
    />
  )
  if (!props.happened) {
    return (
      <Field label={props.label} hint={props.hint}>
        {input}
      </Field>
    )
  }
  const quick = [
    { label: 'Today', value: today },
    { label: 'Yesterday', value: dayBeforeThis(today) },
  ]
  const other = day !== '' && !quick.some(({ value }) => value === day)
  return (
    <div className="day-field" role="group" aria-label={props.label}>
      {quick.map(({ label, value }) => (
        <button
          key={value}
          type="button"
          aria-pressed={day === value}
          onClick={() => change(value)}
        >
          {label}
        </button>
      ))}
      {/* The field itself lies over this, unseen, so that a tap opens the phone's picker. */}
      <div className={other ? 'other-day chosen' : 'other-day'}>
        <Calendar size={18} aria-hidden="true" />
        {other ? dueDay(day, today) : 'Other day'}
        {input}
      </div>
    </div>
  )
}

/** A choice between a few views, all in sight. */
export function Switch<T extends string>(props: {
  label: string
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className="switch" role="group" aria-label={props.label}>
      {props.options.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          aria-pressed={value === props.value}
          onClick={() => props.onChange(value)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
