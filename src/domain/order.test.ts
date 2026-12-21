import { expect, it } from 'vitest'
import { newestFirst } from './order.ts'

it('orders by day, then by when it was added, then by id', () => {
  const entry = (id: string, date: string, createdAt: number) => ({ id, date, createdAt })
  const entries = [
    entry('a', '2026-12-18', 9),
    entry('b', '2026-12-19', 1),
    entry('c', '2026-12-19', 2),
    entry('d', '2026-12-19', 2),
  ]
  const ids = (list: typeof entries) => [...list].sort(newestFirst).map(({ id }) => id)
  expect(ids(entries)).toEqual(['d', 'c', 'b', 'a'])
  expect(ids([...entries].reverse())).toEqual(['d', 'c', 'b', 'a'])
})
