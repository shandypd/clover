import { formatDigits } from '../domain/money.ts'
import { sumOf, type Books } from '../domain/dues.ts'
import { newestFirst } from '../domain/order.ts'
import type { Payment } from '../domain/records.ts'
import { dueDay, fitted, topUpText } from './format.ts'
import { useMayLeave } from './leaving.ts'
import { ListText } from './ListText.tsx'

/** Payments in sight before Show all. */
const RECENT = 3

/** The payments of a bill, newest first, each to correct or delete. */
export function PaidList(props: {
  books: Books
  today: string
  /** Every one is in sight, not only the newest. */
  all: boolean
  onAll: () => void
  onPayment: (payment: Payment) => void
}) {
  const { books, today, all } = props
  const mayLeave = useMayLeave()
  const paid = books.payments.toSorted(newestFirst)
  if (paid.length === 0) return null
  return (
    <section>
      <h3>Paid</h3>
      <ul className="bills">
        {(all ? paid : paid.slice(0, RECENT)).map((payment) => (
          <li key={payment.id}>
            <button
              type="button"
              className="row"
              onClick={() => {
                if (mayLeave()) props.onPayment(payment)
              }}
            >
              <ListText
                name={dueDay(payment.date, today)}
                detail={whatFor(books, payment, today)}
              />
              <span className="amount" style={fitted(formatDigits(payment.amount))}>
                {formatDigits(payment.amount)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {!all && paid.length > RECENT && (
        <button type="button" className="chip" onClick={() => props.onAll()}>
          Show all {paid.length}
        </button>
      )}
    </section>
  )
}

function whatFor({ dues }: Books, payment: Payment, today: string) {
  if (payment.towardsMissed) return topUpText(payment)
  const covered = dues.filter(({ id }) => payment.paidTo.some(({ dueId }) => dueId === id))
  const [first] = covered
  if (!first) return null
  const months = sumOf(covered, ({ everyMonths }) => everyMonths)
  const due = dueDay(first.due, today)
  return months > 1 ? `${months} months from ${due}` : `Due ${due}`
}
