import { describe, expect, it } from 'vitest'
import { incomingWins } from './merge.ts'

describe('incomingWins', () => {
  const at = (updatedAt: number, deletedAt: number | null = null, name = '') => ({
    id: 'a',
    updatedAt,
    deletedAt,
    name,
  })

  it('takes the newest edit, and deletions on a tie', () => {
    expect(incomingWins(at(1), at(2))).toBe(true)
    expect(incomingWins(at(2), at(1, 1))).toBe(false)
    expect(incomingWins(at(2), at(2, 2))).toBe(true)
    expect(incomingWins(at(2, 2), at(2))).toBe(false)
  })

  it('settles ties the same way on both devices', () => {
    const [a, b] = [at(1, null, 'a'), at(1, null, 'b')]
    expect(incomingWins(a, b)).not.toBe(incomingWins(b, a))
    expect(incomingWins(a, { ...a })).toBe(false)
  })
})
