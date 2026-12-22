import type { ReactNode } from 'react'

/** The last digits of an account number, which a name ends with, such as "Example Bank ··7890". */
const ENDING = /^(.*?)\s*(··\S+)$/

/**
 * A name and its detail in a list row. Each stops after two lines. The last digits of an account
 * stay in sight, since they tell two accounts of one bank apart.
 */
export function ListText(props: { name: string; detail?: ReactNode }) {
  const ending = ENDING.exec(props.name)
  return (
    <span>
      <span className="list-name">
        <span className="list-name-head">{ending ? ending[1] : props.name}</span>
        {ending && <span className="list-name-tail">{ending[2]}</span>}
      </span>
      {props.detail && <small className="list-detail">{props.detail}</small>}
    </span>
  )
}
