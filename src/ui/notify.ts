import { useSyncExternalStore } from 'react'

/** What was just done, such as "Internet: 300.000 paid", and what follows from it. */
export interface Notice {
  readonly title: string
  readonly detail?: string | undefined
}

let shown: Notice | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function change(next: Notice | null) {
  shown = next
  for (const listener of listeners) listener()
}

/**
 * Says for a moment that something was done, in place of what was said before. Never for what the
 * user has to act on, which would be gone before it is read.
 */
export const notify = (title: string, detail?: string) => change({ title, detail })
export const dismissNotice = () => change(null)
export const useNotice = () => useSyncExternalStore(subscribe, () => shown)
