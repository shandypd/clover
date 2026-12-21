import { Plus, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

/** Shown while a page reads its data. Page animations wait until it is gone. */
export function Loading() {
  return <p className="loading">Loading…</p>
}

/** What a page shows before anything is added, with a button for the first step if there is one. */
export function Empty(props: {
  icon: LucideIcon
  children: ReactNode
  action?: { label: string; onClick: () => void } | undefined
}) {
  const { icon: Icon, action } = props
  return (
    <div className="empty">
      <span className="empty-icon" aria-hidden="true">
        <Icon size={28} />
      </span>
      <p>{props.children}</p>
      {action && (
        <button type="button" className="primary" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  )
}

/** Adds one more, at the end of a list. */
export function AddToList(props: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="tonal add-to-list" onClick={props.onClick}>
      <Plus size={20} aria-hidden="true" />
      {props.label}
    </button>
  )
}
