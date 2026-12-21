export interface Mergeable {
  readonly id: string
  readonly updatedAt: number
  readonly deletedAt: number | null
}

/** Key order must not matter, or two devices could disagree about equal records. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, part: unknown) =>
    part && typeof part === 'object' && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)))
      : part,
  )
}

export const sameContent = (a: unknown, b: unknown) => canonical(a) === canonical(b)

/** Newest edit wins. Ties are settled the same way on every device: deletions first. */
export function incomingWins(local: Mergeable, incoming: Mergeable): boolean {
  if (incoming.updatedAt !== local.updatedAt) return incoming.updatedAt > local.updatedAt
  if ((incoming.deletedAt === null) !== (local.deletedAt === null)) {
    return incoming.deletedAt !== null
  }
  return canonical(incoming) > canonical(local)
}
