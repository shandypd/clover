import { describe, expect, it } from 'vitest'
import { bill, deleted, payment, records } from '../testData.ts'
import { rowsOf } from './dueRows.ts'
import { incomingWins, type Mergeable } from './merge.ts'
import { money } from './money.ts'
import { monthAt, monthOf, periodRange } from './period.ts'
import type { Payment, RecordSet, Recurring } from './records.ts'
import { nextDue, perMonth, setAside, termsAt, withNext } from './recurring.ts'
import { ruleProblems } from './rules.ts'

/**
 * What must hold for any history, checked on many made-up ones. Each comes from its number, so a
 * failure names the history that broke, and running it again gives the same one.
 */
const HISTORIES = 300
const TODAY = '2026-12-18'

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

const listOf = <T>(count: number, make: (index: number) => T) =>
  Array.from({ length: count }, (_, index) => make(index))

/** Days around the start and end of months come up often, since that is where counting goes wrong. */
function dayIn(random: Random, from = '2025-11-01'): string {
  // Half of them in the last two months, so that several often share a day.
  const month = random(2) === 0 ? 12 + random(2) : random(14)
  const year = 2025 + Math.floor((10 + month) / 12)
  const days = [1, 2, 27, 28, 1 + random(28)]
  const day = days[random(days.length)] ?? 1
  const date = `${year}-${String(((10 + month) % 12) + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  return date < from ? from : date > TODAY ? TODAY : date
}

/** Bills that start, end, change and are deleted at any time, each paid now and then. */
function anyHistory(random: Random): RecordSet {
  const amount = () => money(1 + random(5_000_000))
  const chance = (percent: number) => random(100) < percent
  const gone = () => (chance(10) ? deleted : {})
  // So few moments that many are the same, as after merging two devices.
  const added = () => ({ createdAt: random(6) })
  const pick = <T>(list: readonly T[]) => list[random(list.length)] as T
  const bills = listOf(random(5), (index) => {
    const terms = { amount: amount(), everyMonths: pick([1, 1, 2, 3, 12]) }
    const firstDue = dayIn(random)
    const endDate = chance(20) ? dayIn(random, firstDue) : null
    return bill(`r${index}`, { ...terms, firstDue, endDate, ...added(), ...gone() })
  })
  const payments: Payment[] = []
  for (const one of bills) {
    for (let count = random(4); count > 0; count--) {
      const fields = {
        date: dayIn(random),
        amount: amount(),
        billId: one.id,
        due: nextDue(one, payments),
        months: pick([1, 2, 12]),
        setsPrice: chance(30),
        note: one.name,
      }
      payments.push(payment(`${one.id} ${count}`, { ...fields, ...added(), ...gone() }))
    }
  }
  return { recurring: bills, payments }
}

const MONTHS = listOf(14, (index) => monthAt(2025 * 12 + 10 + index))

/** Runs a check on every history, and says which one broke it. */
const inEvery = (check: (all: RecordSet, random: Random) => void) => () => {
  for (let seed = 1; seed <= HISTORIES; seed++) {
    const random = randomFrom(seed)
    const all = anyHistory(random)
    try {
      check(all, random)
    } catch (error) {
      if (error instanceof Error) error.message = `History ${seed}: ${error.message}`
      throw error
    }
  }
}

const sum = (list: readonly { amount: number }[]) =>
  list.reduce((total, { amount }) => total + amount, 0)

describe('any history', () => {
  it(
    'sets aside each month what the rows add up to, and lists every bill still to pay',
    inEvery((all) => {
      const plan = setAside(all, TODAY)
      expect(plan.usual.amount).toBe(sum(plan.dues.map(({ usual }) => usual)))
      expect(plan.target.amount).toBe(sum(plan.dues.map(({ target }) => target)))
      const rows = rowsOf(plan.dues, TODAY)
      const listed = new Set(rows.map(({ due }) => due.bill.id))
      for (const one of all.recurring.filter(({ deletedAt }) => deletedAt === null)) {
        const due = nextDue(one, all.payments)
        const owed = one.endDate === null || due <= one.endDate
        expect(listed.has(one.id), one.id).toBe(owed)
      }
      // A bill being saved for asks its share of a month, never more.
      for (const due of plan.dues) {
        if (due.usual.amount > 0) expect(due.usual).toEqual(due.monthly)
      }
    }),
  )

  it(
    'gives the same figures however the records are stored',
    inEvery((all) => {
      const reversed = {
        recurring: [...all.recurring].reverse(),
        payments: [...all.payments].reverse(),
      }
      const figures = (records: RecordSet) => {
        const { usual, target, dues } = setAside(records, TODAY)
        return { usual, target, dues: dues.map(({ bill: one, due }) => [one.id, due]) }
      }
      expect(figures(reversed)).toEqual(figures(all))
      expect(ruleProblems(reversed, TODAY).sort()).toEqual(ruleProblems(all, TODAY).sort())
    }),
  )

  it(
    'takes back the price of a payment that is corrected or deleted',
    inEvery((all, random) => {
      for (const one of all.recurring) {
        const payments = all.payments.filter(
          ({ billId, deletedAt }) => billId === one.id && deletedAt === null,
        )
        const without = payments.slice(0, -1)
        const newest = payments.at(-1)
        if (!newest) continue
        const price = (list: Payment[]) =>
          termsAt(one, list, nextDue(one, [...without, newest])).amount.amount
        const amount = money(1 + random(5_000_000))
        // Added last, it sets the price. Its correction sets it again, and without it the rest do.
        const last = { ...newest, setsPrice: true, createdAt: 100 }
        expect(price([...without, last])).toBe(newest.amount.amount)
        expect(price([...without, { ...last, amount }])).toBe(amount.amount)
        expect(price([...without, { ...last, ...deleted }])).toBe(price(without))
      }
    }),
  )

  it(
    'never changes the price of a month that is over, unless it is still unpaid',
    inEvery((all, random) => {
      for (const one of all.recurring.filter(({ deletedAt }) => deletedAt === null)) {
        const payments = all.payments.filter(
          ({ billId, deletedAt }) => billId === one.id && deletedAt === null,
        )
        const added = { ...one, startDate: '2025-11-01' }
        /** The share of a month that the price of a month comes to. */
        const share = (edited: Recurring, month: (typeof MONTHS)[number]) =>
          perMonth(termsAt(edited, payments, periodRange(month).last))
        let edited = added
        // Changed one to three times, and the date may move too, but not to a month that is over.
        for (let times = 1 + random(3); times > 0; times--) {
          const due = nextDue(edited, payments)
          const next = random(3) === 0 ? `2027-0${1 + random(9)}-15` : due
          const months = [1, 2, 3, 12][random(4)] ?? 1
          const terms = { amount: money(1 + random(5_000_000)), everyMonths: months }
          const before = edited
          edited = withNext(before, payments, due, next, terms, 'new', TODAY)
          for (const month of MONTHS.filter((month) => periodRange(month).last < TODAY)) {
            if (due <= periodRange(month).last) continue
            expect(share(edited, month)).toEqual(share(before, month))
          }
        }
        const row = setAside(records({ recurring: [edited], payments }), TODAY).dues[0]
        if (!row) continue
        // A payment for this month or a later one decides what the months up to it count.
        const paid = payments.some(({ due, months }) => monthOf(due) + months > monthOf(TODAY))
        if (paid) continue
        expect(share(edited, monthAt(monthOf(TODAY)))).toEqual(row.monthly)
      }
    }),
  )

  it(
    'merges edits to the same record in any order',
    inEvery((_all, random) => {
      const versions = listOf(5, (): Mergeable & { name: string } => {
        const updatedAt = 1 + random(3)
        const deletedAt = random(3) === 0 ? updatedAt : null
        return { id: 'a', updatedAt, deletedAt, name: `Name ${random(3)}` }
      })
      const merged = (list: typeof versions) =>
        list.reduce((local, incoming) => (incomingWins(local, incoming) ? incoming : local))
      expect(merged([...versions].reverse())).toEqual(merged(versions))
      expect(merged([...versions.slice(2), ...versions.slice(0, 2)])).toEqual(merged(versions))
    }),
  )
})
