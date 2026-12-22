import { formatDigits, formatMoney } from '../domain/money.ts'
import { biggestAsks, type SetAside } from '../domain/recurring.ts'
import { dueDay, partOf } from './format.ts'
import { Hero } from './Hero.tsx'
import { ListText } from './ListText.tsx'

/** What to set aside this month, the bills that make it up, and what should be saved by its end. */
export function SetAsideCard({ plan, today }: { plan: SetAside; today: string }) {
  const { named, others } = biggestAsks(plan.dues)
  const shares = named.map(({ bill, monthly }) => ({ key: bill.id, name: bill.name, monthly }))
  if (others) {
    shares.push({ key: 'others', name: `${others.count} others`, monthly: others.monthly })
  }
  return (
    <Hero main={{ label: 'Set aside this month', value: formatMoney(plan.monthly) }}>
      {/* One bill alone is the whole figure above. */}
      {shares.length > 1 && (
        <>
          <div className="split" aria-hidden="true">
            {shares.map(({ key, monthly }) => (
              <span key={key} style={partOf(monthly.amount, plan.monthly.amount)} />
            ))}
          </div>
          <ul className="shares">
            {shares.map(({ key, name, monthly }) => (
              <li key={key}>
                <ListText name={name} />
                <span className="amount">{formatDigits(monthly)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <dl className="hero-by">
        <dt>Should have by {dueDay(plan.monthEnd, today)}</dt>
        <dd>{formatDigits(plan.shouldHave)}</dd>
      </dl>
    </Hero>
  )
}
