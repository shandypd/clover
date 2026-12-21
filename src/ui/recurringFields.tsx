import { Field } from './fields.tsx'

/** How many months a payment covers: one period or more, such as a year at once. */
export function CoversField(props: {
  everyMonths: number
  defaultValue: number
  onChange?: (months: number) => void
}) {
  const { everyMonths, defaultValue } = props
  const months = [...new Set([1, 2, 3, 6, 12, 24, 36, everyMonths, everyMonths * 2, defaultValue])]
    .filter((count) => count >= everyMonths && count <= 120)
    .sort((a, b) => a - b)
  return (
    <Field label="Pays for">
      <select
        name="months"
        defaultValue={defaultValue}
        onChange={(event) => props.onChange?.(Number(event.target.value))}
      >
        {months.map((count) => (
          <option key={count} value={count}>
            {count === 1 ? '1 month' : `${count} months`}
          </option>
        ))}
      </select>
    </Field>
  )
}
