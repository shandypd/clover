import { formatDigits } from '../domain/money.ts'
import { newestFirst } from '../domain/order.ts'
import type { Payment, Recurring } from '../domain/records.ts'
import { isTopUp } from '../domain/topUps.ts'
import { dueDay, fitted, topUpText } from './format.ts'
import { useMayLeave } from './leaving.ts'
import { ListText } from './ListText.tsx'

/** Payments in sight before Show all. */
const RECENT = 3

/** The payments of a bill, newest first, each to correct or delete. */
export function PaidList(props: {
  bill: Recurring
  payments: readonly Payment[]
  today: string
  /** Every one is in sight, not only the newest. */
  all: boolean
  onAll: () => void
  onPayment: (payment: Payment) => void
}) {
  const { bill, today, all } = props
  const mayLeave = useMayLeave()
  const paid = props.payments
    .filter(({ billId, deletedAt }) => billId === bill.id && deletedAt === null)
    .sort(newestFirst)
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
              <ListText name={dueDay(payment.date, today)} detail={whatFor(payment, today)} />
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

function whatFor(payment: Payment, today: string) {
  if (isTopUp(payment)) return topUpText(payment)
  const due = dueDay(payment.due, today)
  return payment.months > 1 ? `${payment.months} months from ${due}` : `Due ${due}`
}
