import { setAside } from '../domain/dues.ts'
import { missedOf } from '../domain/missed.ts'
import { formatDigits } from '../domain/money.ts'
import type { RecordSet } from '../domain/records.ts'
import { dueDay, endText, unbroken } from './format.ts'

/** What a payment just made did, and how its bill stands now. */
export function paidNotice(
  records: RecordSet,
  id: string,
  today: string,
): [string, string | undefined] {
  const paid = records.payments.find((payment) => payment.id === id)
  if (!paid) return ['Payment saved', undefined]
  const name = records.bills.find((bill) => bill.id === paid.billId)?.name ?? paid.note
  const title =
    paid.amount.amount > 0 ? `${name}: ${formatDigits(paid.amount)} paid` : `${name} cleared`
  return [title, standing(records, paid.billId, today)]
}

/** What is left to pay of a bill, or else when it is due next. */
export function standing(records: RecordSet, billId: string, today: string): string | undefined {
  const dues = setAside(records, today).dues.filter(({ bill }) => bill.id === billId)
  const [missed, next] = [missedOf(dues)[0], dues[0]]
  if (missed) return `${formatDigits(missed.owed)} left to pay`
  if (next) return `Next due ${next.due === today ? 'today' : unbroken(dueDay(next.due, today))}`
  const endDate = records.bills.find(({ id }) => id === billId)?.endDate
  return endDate ? endText(endDate, today) : undefined
}
