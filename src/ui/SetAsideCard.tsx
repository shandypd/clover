import { biggestAsks } from '../domain/dueRows.ts'
import type { SetAside } from '../domain/dues.ts'
import { formatDigits, formatMoney } from '../domain/money.ts'
import { partOf, TARGET, THIS_MONTH } from './format.ts'
import { Hero } from './Hero.tsx'
import { ListText } from './ListText.tsx'

/** What to set aside this month, what should be saved by its end, and the bills that make it up. */
export function SetAsideCard({ plan }: { plan: SetAside }) {
  const { named, others } = biggestAsks(plan.dues)
  const shares = named.map(({ bill, monthly }) => ({ key: bill.id, name: bill.name, monthly }))
  if (others) {
    shares.push({ key: 'others', name: `${others.count} others`, monthly: others.monthly })
  }
  return (
    <Hero main={{ label: THIS_MONTH, value: formatMoney(plan.monthly) }}>
      {plan.shouldHave.amount !== plan.monthly.amount && (
        <dl className="hero-target">
          <dt>{TARGET}</dt>
          <dd>{formatDigits(plan.shouldHave)}</dd>
        </dl>
      )}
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
    </Hero>
  )
}
