import { describe, expect, it } from 'vitest'
import { BillLife } from '../testData.ts'
import { coverings } from './changes.ts'
import { biggestAsks, rowsOf } from './dueRows.ts'
import { comingAt, comingOf, isAfterEnd, leftOf, setAside, sumOf } from './dues.ts'
import { incomingWins, type Mergeable } from './merge.ts'
import { missedOf } from './missed.ts'
import { money } from './money.ts'
import { monthAt, monthOf, periodOf, periodRange } from './period.ts'
import { billSchema, dueDateSchema, paymentSchema, type RecordSet } from './records.ts'
import { ruleProblems } from './rules.ts'

/**
 * What must hold for any history, checked on many made-up ones. Each comes from its number, so a
 * failure names the history that broke, and running it again gives the same one.
 */
const HISTORIES = 300

type Random = (below: number) => number

/** A small generator of repeatable numbers (mulberry32). */
function randomFrom(seed: number): Random {
  let state = seed * 0x9e3779b9
  return (below) => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32) * below)
  }
}

const later = (day: string, days: number) =>
  new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10)
const lastOfMonth = (day: string) => periodRange(periodOf(day)).last

const KINDS = [
  ...['pay', 'pay', 'pay', 'part', 'clear', 'ahead', 'price', 'move', 'often', 'end'],
  ...['correct', 'delete', 'left'],
] as const
type Kind = (typeof KINDS)[number]

/** One of a list that is not empty. */
function pickOf<T>(random: Random, list: readonly T[]): T {
  const one = list[random(list.length)]
  if (one === undefined) throw new Error('Nothing to pick from')
  return one
}

/** Some change to a bill on a day, or null when that cannot be done then. */
function anyChange(life: BillLife, today: string, random: Random): Kind | null {
  const amount = () => money(1 + random(5_000_000))
  const kind = pickOf(random, KINDS)
  const books = life.on(today)
  const left = life.left(today)
  const coming = comingOf(books, today)
  const isEnded = !coming || isAfterEnd(books.bill, coming.due)
  const some = pickOf(random, [...life.books.payments, null])
  if (kind === 'pay' && (left > 0 || !isEnded)) life.pay(today)
  else if (kind === 'part' && left > 1) life.pay(today, { amount: 1 + random(left - 1) })
  else if (kind === 'clear' && left > 0) life.pay(today, { amount: random(left), clears: true })
  else if (kind === 'ahead' && left === 0 && !isEnded) {
    const { months } = pickOf(random, coverings(books, comingAt(books, today)).slice(0, 3))
    life.pay(today, { amount: amount().amount, months, setsPrice: random(2) === 0 })
  } else if (kind === 'price') life.edit(today, { amount: amount() })
  else if (kind === 'often') life.edit(today, { everyMonths: pickOf(random, [1, 2, 3, 6, 12]) })
  else if (kind === 'end') life.edit(today, { endDate: isEnded ? null : today })
  else if (kind === 'left' && left > 0) life.correctLeft(today, amount().amount)
  else if (kind === 'delete' && some) life.delete(today, some.id)
  else if (kind === 'correct' && some) {
    life.correct(today, some.id, { amount: amount().amount })
  } else if (kind === 'move') {
    try {
      life.edit(today, { due: later(today, random(200)) })
    } catch (error) {
      // Refused, as another due date is there already.
      if (error instanceof Error && error.message.startsWith('Next due must be')) return null
      throw error
    }
  } else return null
  return kind
}

/** Plays the lives of many bills. `check` sees each day that something was done, before and after. */
function inEvery(
  check: (life: BillLife, today: string, change: () => Kind | null, random: Random) => void,
) {
  return () => {
    for (let seed = 1; seed <= HISTORIES; seed++) {
      const random = randomFrom(seed)
      let today = later('2026-01-01', random(60))
      const due = later(today, random(300) - 30)
      const life = new BillLife(
        { amount: money(1 + random(5_000_000)), everyMonths: [1, 1, 3, 12][random(4)] ?? 1, due },
        today,
      )
      try {
        for (let step = 0; step < 20; step++) {
          today = later(today, random(40))
          check(life, today, () => anyChange(life, today, random), random)
        }
      } catch (error) {
        if (error instanceof Error) error.message = `History ${seed}, ${today}: ${error.message}`
        throw error
      }
    }
  }
}

/** Each kind of change happened often enough to say something. */
const expectAll = (happened: Map<Kind, number>, kinds: readonly Kind[] = KINDS) => {
  for (const kind of kinds) expect(happened.get(kind) ?? 0, kind).toBeGreaterThan(50)
}
const count = (happened: Map<Kind, number>, kind: Kind | null) => {
  if (kind) happened.set(kind, (happened.get(kind) ?? 0) + 1)
}

describe('any history', () => {
  it('keeps records that can be stored, each due date once and in order', () => {
    const happened = new Map<Kind, number>()
    inEvery((life, _today, change) => {
      count(happened, change())
      const { bill, dues, payments } = life.books
      billSchema.parse(bill)
      for (const payment of payments) paymentSchema.parse(payment)
      for (const [index, one] of dues.entries()) {
        dueDateSchema.parse(one)
        expect(one.number).toBe(index)
      }
      const unpaid = dues.filter((one) => leftOf(one, payments) > 0).map(({ due }) => due)
      expect(unpaid).toEqual([...new Set(unpaid)].sort())
    })()
    expectAll(happened)
  })

  it(
    'adds up what was missed, what is due this month and the shares, on every part of the page',
    inEvery((life, today, change) => {
      change()
      const { dues, monthly, shouldHave } = life.plan(today)
      expect(monthly.amount).toBe(sumOf(dues, ({ saving }) => saving.monthly.amount))
      expect(sumOf(biggestAsks(dues).named, (one) => one.monthly.amount)).toBe(monthly.amount)
      const missed = sumOf(missedOf(dues), ({ owed }) => owed.amount)
      const coming = dues.filter(({ overdue }) => !overdue)
      const needed = sumOf(coming, ({ due, left, saving }) =>
        due <= lastOfMonth(today) ? left.amount : saving.shouldHave.amount,
      )
      expect(missed + needed).toBe(shouldHave.amount)
      expect(rowsOf(dues, today)).toHaveLength(coming.length > 0 ? 1 : 0)
    }),
  )

  it(
    'has the whole price by the end of the month before it is due, asking each month what is missing',
    inEvery((life, today, change) => {
      change()
      const next = life.plan(today).dues.at(-1)
      if (!next || next.due <= lastOfMonth(today)) return
      let had = next.saving.shouldHave.amount
      for (let month = monthOf(today) + 1; month < monthOf(next.due); month++) {
        const { last } = periodRange(monthAt(month))
        const then = life.plan(last).dues.find(({ id }) => id === next.id)
        had += then?.saving.monthly.amount ?? 0
        expect(then?.saving.shouldHave.amount, last).toBe(had)
      }
      expect(had).toBe(next.price.amount)
    }),
  )

  it('never changes what was missed with an edit of the bill', () => {
    const happened = new Map<Kind, number>()
    inEvery((life, today, change) => {
      const before = life.dues(today).filter(([due]) => String(due) < today)
      const kind = change()
      if (kind !== 'price' && kind !== 'move' && kind !== 'often') return
      const after = life.dues(today).filter(([due]) => String(due) < today)
      expect(after).toEqual(before)
      if (before.length > 0) count(happened, kind)
    })()
    expectAll(happened, ['price', 'move', 'often'])
  })

  it('never changes what this month asks by paying what was missed, or by correcting that', () => {
    const happened = new Map<Kind, number>()
    inEvery((life, today, change) => {
      const [before, owed] = [life.figures(today)[0], life.left(today)]
      const kind = change()
      if (owed === 0 || !(['pay', 'part', 'clear', 'left'] as const).some((one) => one === kind)) {
        return
      }
      expect(life.figures(today)[0]).toBe(before)
      count(happened, kind)
    })()
    expectAll(happened, ['pay', 'part', 'clear', 'left'])
  })

  it('is as it was when a payment is deleted on the day it was made', () => {
    const happened = new Map<Kind, number>()
    inEvery((life, today, change) => {
      const payments = life.books.payments.length
      const before = life.plan(today).dues
      const { books } = life
      const kind = change()
      const made = life.books.payments.at(-1)
      if (!made || life.books.payments.length <= payments) return
      const after = life.books
      life.delete(today, made.id)
      // More due dates can show, as those paid ahead are there again.
      const again = life.plan(today).dues.slice(0, before.length)
      expect(again.map(({ due, left }) => [due, left])).toEqual(
        before.map(({ due, left }) => [due, left]),
      )
      expect(life.books.bill).toEqual(books.bill)
      life.books = after
      count(happened, kind)
    })()
    expectAll(happened, ['pay', 'part', 'clear', 'ahead'])
  })

  it(
    'gives the same however the records are stored',
    inEvery((life, today, change) => {
      change()
      const all = life.records()
      const reversed: RecordSet = {
        ...{ bills: all.bills.toReversed(), dues: all.dues.toReversed() },
        ...{ payments: all.payments.toReversed(), settings: [] },
      }
      expect(setAside(reversed, today)).toEqual(setAside(all, today))
      expect(ruleProblems(reversed, today)).toEqual(ruleProblems(all, today))
    }),
  )

  it('merges edits to the same record in any order', () => {
    for (let seed = 1; seed <= HISTORIES; seed++) {
      const random = randomFrom(seed)
      const versions = Array.from({ length: 5 }, (): Mergeable & { name: string } => {
        const updatedAt = 1 + random(3)
        const deletedAt = random(3) === 0 ? updatedAt : null
        return { id: 'a', updatedAt, deletedAt, name: `Name ${random(3)}` }
      })
      const merged = (list: typeof versions) =>
        list.reduce((local, incoming) => (incomingWins(local, incoming) ? incoming : local))
      expect(merged(versions.toReversed())).toEqual(merged(versions))
      expect(merged([...versions.slice(2), ...versions.slice(0, 2)])).toEqual(merged(versions))
    }
  })
})
