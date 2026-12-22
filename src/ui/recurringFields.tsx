import { Field } from './fields.tsx'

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
