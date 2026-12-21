/** What places an entry in a list. */
export interface Placed {
  readonly id: string
  /** The day it happened. */
  readonly date: string
  /** When it was added. */
  readonly createdAt: number
}

/**
 * The one order of entries in every list: by day, and within a day the one added last first. Two
 * added at the same moment on different devices go by id, so that each device shows the same.
 */
export function newestFirst(a: Placed, b: Placed): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1
  if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt
  if (a.id !== b.id) return a.id < b.id ? 1 : -1
  return 0
}
