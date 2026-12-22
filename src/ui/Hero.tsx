import type { ReactNode } from 'react'
import { fitted } from './format.ts'

export interface Stat {
  readonly label: string
  readonly value: string
  /** A line below, such as the time of day. */
  readonly note?: string | null | undefined
}

/** A page's main figure, large, with what explains it below. */
export function Hero(props: { main: Stat; children?: ReactNode }) {
  const { main, children } = props
  return (
    <div className="hero">
      <dl className="hero-main">
        <div>
          <dt>{main.label}</dt>
          <dd style={fitted(main.value)}>{main.value}</dd>
          {main.note && <small className="pill">{main.note}</small>}
        </div>
      </dl>
      {children}
    </div>
  )
}
