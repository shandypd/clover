import { fitted } from './format.ts'

export interface Stat {
  readonly label: string
  readonly value: string
  /** A line below, such as the change since the month before. */
  readonly note?: string | null | undefined
}

/** A page's main figure, large, with smaller ones below it. */
export function Hero(props: { main: Stat; stats?: readonly Stat[] }) {
  const { main, stats = [] } = props
  return (
    <div className="hero">
      <dl className="hero-main">
        <div>
          <dt>{main.label}</dt>
          <dd style={fitted(main.value)}>{main.value}</dd>
          {main.note && <small className="pill">{main.note}</small>}
        </div>
      </dl>
      {stats.length > 0 && (
        <dl className="hero-stats">
          {stats.map((stat) => (
            <div key={stat.label}>
              <dt>{stat.label}</dt>
              <dd>{stat.value}</dd>
              {stat.note && <small>{stat.note}</small>}
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}
