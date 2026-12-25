import { describe, expect, it } from 'vitest'
import { bill, deleted, payment, settings } from '../testData.ts'
import { withBuffer } from './buffer.ts'
import { rowsOf } from './dueRows.ts'
import { incomingWins, type Mergeable } from './merge.ts'
import { missedOf, type Missed } from './missed.ts'
import { money } from './money.ts'
import { monthAt, monthOf, periodOf, periodRange } from './period.ts'
import type { Payment, RecordSet, Recurring } from './records.ts'
import {
  biggestAsks,
  lastPayment,
  nextComing,
  nextDue,
  perMonth,
  setAside,
  termsAt,
  type Due,
  duesCovered,
  withComing,
  withEnd,
  withNext,
  withTerms,
} from './recurring.ts'
import { ruleProblems } from './rules.ts'
import { topUpOf } from './topUps.ts'

/**
 * What must hold for any history, checked on many made-up ones. Each comes from its number, so a
 * failure names the history that broke, and running it again gives the same one.
 */
const HISTORIES = 300
const TODAY = '2026-12-18'
const MONTH_END = periodRange(periodOf(TODAY)).last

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

/**
 * Bills that start, end, change and are deleted at any time, each paid now and then. Some have a
 * buffer of their own, or none, and the rest the default one when there is one.
 */
function anyHistory(random: Random, prefix = ''): RecordSet {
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
    return bill(`${prefix}r${index}`, {
      ...terms,
      buffer: pick([null, null, 0, 7]),
      firstDue,
      endDate,
      ...added(),
      ...gone(),
    })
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
  return { recurring: bills, payments, settings: chance(50) ? [settings(10)] : [] }
}

/** The same history, with the price of some bills changed or corrected on days up to today. */
function withPriceChanges(all: RecordSet, random: Random): RecordSet {
  const recurring = all.recurring.map((one) => {
    let changed = one
    for (let times = random(3); times > 0; times--) {
      const terms = { amount: money(1 + random(5_000_000)), everyMonths: one.everyMonths }
      const how = random(4) === 0 ? 'fix' : 'new'
      const due = nextDue(changed, all.payments)
      changed = withTerms(changed, all.payments, due, terms, how, dayIn(random))
    }
    return changed
  })
  return { ...all, recurring }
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

/** What is needed for a due date: its price, with its buffer until it is missed. */
const whole = ({ price, buffer, overdue }: Due) => (overdue ? price : withBuffer(price, buffer))

const missedOfBill = (dues: readonly Due[], id: string) => {
  const missed = missedOf(dues).find((one) => one.bill.id === id)
  if (!missed) throw new Error(`${id} is not missed`)
  return missed
}

/** A payment of any amount towards what was missed. */
const topUp = (missed: Missed, amount: number, nothingLeft = false, id = 'top-up') =>
  payment(id, {
    date: TODAY,
    amount: money(amount),
    billId: missed.bill.id,
    note: missed.bill.name,
    ...topUpOf(missed, nothingLeft ? missed.owed.amount - amount : 0),
  })

describe('any history', () => {
  it(
    'sets aside each month what the bills add up to, and lists every bill still to pay',
    inEvery((history, random) => {
      const all = withPriceChanges(history, random)
      const plan = setAside(all, TODAY)
      expect(plan.monthly.amount).toBe(sum(plan.dues.map(({ saving }) => saving.monthly)))
      const rows = rowsOf(plan.dues, TODAY)
      // Each bill once in what is coming, and once in what was missed.
      const coming = rows.map(({ due }) => due.bill.id)
      const missed = missedOf(plan.dues).map(({ bill: one }) => one.id)
      expect(new Set(coming).size).toBe(coming.length)
      expect(new Set(missed).size).toBe(missed.length)
      expect(rows.some(({ due }) => due.due < TODAY)).toBe(false)
      const listed = new Set([...coming, ...missed])
      for (const one of all.recurring.filter(({ deletedAt }) => deletedAt === null)) {
        const due = nextDue(one, all.payments)
        const owed = one.endDate === null || due <= one.endDate
        expect(listed.has(one.id), one.id).toBe(owed)
        // One that goes on always has something coming.
        if (one.endDate === null) expect(coming, one.id).toContain(one.id)
        // From the oldest unpaid due date on, each one counts.
        const first = plan.dues.find(({ bill }) => bill.id === one.id)
        expect(first?.due).toBe(owed ? due : undefined)
      }
    }),
  )

  it(
    'shows the biggest bills first, each once, adding up to the figure of the month',
    inEvery((history, random) => {
      // Two histories together, so that there are often more bills than the card names.
      const more = anyHistory(random, 'more ')
      const both = {
        recurring: [...history.recurring, ...more.recurring],
        payments: [...history.payments, ...more.payments],
        settings: history.settings,
      }
      const plan = setAside(withPriceChanges(both, random), TODAY)
      const { named, others } = biggestAsks(plan.dues)
      const amounts = named.map(({ monthly }) => monthly)
      expect(sum(others ? [...amounts, others.monthly] : amounts)).toBe(plan.monthly.amount)
      expect(new Set(named.map(({ bill: one }) => one.id)).size).toBe(named.length)
      expect(amounts).toEqual([...amounts].sort((a, b) => b.amount - a.amount))
      const asking = plan.dues.filter(({ saving }) => saving.monthly.amount > 0)
      expect(named.length + (others?.count ?? 0)).toBe(asking.length)
      const smallest = amounts.at(-1)?.amount ?? 0
      for (const { bill: one, saving } of asking) {
        if (named.some((ask) => ask.bill.id === one.id)) continue
        expect(saving.monthly.amount).toBeLessThanOrEqual(smallest)
      }
    }),
  )

  it(
    'counts each missed or due this month in full, and has each later one by the month before',
    inEvery((history, random) => {
      const all = withPriceChanges(history, random)
      const plan = setAside(all, TODAY)
      expect(plan.shouldHave.amount).toBeLessThanOrEqual(sum(plan.dues.map(whole)))
      expect(plan.shouldHave.amount).toBe(sum(plan.dues.map(({ saving }) => saving.shouldHave)))
      for (const each of plan.dues) {
        const { bill: one, due, saving } = each
        if (due <= MONTH_END) {
          expect(saving.shouldHave, due).toEqual(whole(each))
          expect(saving.monthly, due).toEqual(money(0))
          continue
        }
        // By the end of its last month, the months have asked for the whole price.
        const then = setAside(all, saving.until).dues
        const same = then.find((other) => other.bill.id === one.id && other.due === due)
        expect(same?.saving.shouldHave, due).toEqual(whole(each))
      }
    }),
  )

  it('asks each month what is missing, so that every later month still has what was asked', () => {
    let changed = 0
    inEvery((history, random) => {
      const all = withPriceChanges(history, random)
      const plan = setAside(all, TODAY)
      for (const each of plan.dues) {
        const { bill: one, due, saving } = each
        if (due <= MONTH_END) continue
        if (one.changes.length > 0 || all.payments.some((paid) => paid.setsPrice)) changed++
        let had = saving.shouldHave.amount
        for (let month = monthOf(TODAY) + 1; month < monthOf(due); month++) {
          const { last } = periodRange(monthAt(month))
          const then = setAside(all, last).dues.find(
            (other) => other.bill.id === one.id && other.due === due,
          )?.saving
          had += then?.monthly.amount ?? 0
          expect(then?.shouldHave.amount, `${one.id} ${due} on ${last}`).toBe(had)
        }
        expect(had, `${one.id} ${due}`).toBe(whole(each).amount)
      }
    })()
    // The histories do have what this is about.
    expect(changed).toBeGreaterThan(100)
  })

  it(
    'keeps what the months that are over asked when the price changes',
    inEvery((history, random) => {
      const all = withPriceChanges(history, random)
      for (const each of setAside(all, TODAY).dues) {
        const { bill: one, due, buffer, saving } = each
        // Once there is enough, how much more was asked does not show.
        if (due <= MONTH_END || saving.shouldHave.amount === whole(each).amount) continue
        const terms = { ...termsAt(one, all.payments, due), amount: money(1 + random(5_000_000)) }
        const next = nextDue(one, all.payments)
        const edited = withNext(one, all.payments, next, next, terms, 'new', TODAY)
        const recurring = all.recurring.map((other) => (other.id === one.id ? edited : other))
        const after = setAside({ ...all, recurring }, TODAY).dues.find(
          (other) => other.bill.id === one.id && other.due === due,
        )
        if (!after) throw new Error(`${one.id} ${due} is gone`)
        const before = saving.shouldHave.amount - saving.monthly.amount
        const asked = Math.min(
          withBuffer(terms.amount, buffer).amount,
          before + after.saving.monthly.amount,
        )
        expect(after.saving.shouldHave.amount, `${one.id} ${due}`).toBe(asked)
      }
    }),
  )

  it(
    'never changes what to set aside each month when a bill is paid on its due date',
    inEvery((history, random) => {
      const all = withPriceChanges(history, random)
      for (const one of all.recurring.filter(({ deletedAt }) => deletedAt === null)) {
        const due = nextDue(one, all.payments)
        if (one.endDate !== null && due > one.endDate) continue
        const terms = termsAt(one, all.payments, due)
        const paid = payment(`${one.id} on time`, {
          date: due,
          amount: terms.amount,
          billId: one.id,
          due,
          months: terms.everyMonths,
          setsPrice: false,
          note: one.name,
        })
        const after = { ...all, payments: [...all.payments, paid] }
        expect(setAside(after, due).monthly, `${one.id} ${due}`).toEqual(setAside(all, due).monthly)
      }
    }),
  )

  it(
    'never changes what to set aside each month when a missed bill is paid late',
    inEvery((history, random) => {
      const all = withPriceChanges(history, random)
      const before = setAside(all, TODAY)
      for (const each of before.dues) {
        const { bill: one, due, price, everyMonths, overdue } = each
        if (!overdue || due !== nextDue(one, all.payments)) continue
        const paid = payment(`${one.id} late`, {
          date: TODAY,
          amount: price,
          billId: one.id,
          due,
          months: everyMonths,
          setsPrice: false,
          note: one.name,
        })
        const after = setAside({ ...all, payments: [...all.payments, paid] }, TODAY)
        expect(after.monthly, `${one.id} ${due}`).toEqual(before.monthly)
        // What was paid is no longer needed, and nothing else changes.
        expect(after.shouldHave.amount).toBe(before.shouldHave.amount - whole(each).amount)
      }
    }),
  )

  it(
    'adds up what was missed, what is due this month and the shares to what to have',
    inEvery((history, random) => {
      const { dues, shouldHave } = setAside(withPriceChanges(history, random), TODAY)
      const missed = sum(missedOf(dues).flatMap((one) => one.dues.map(whole)))
      const thisMonth = dues.filter(({ due }) => due >= TODAY && due <= MONTH_END)
      const later = dues.filter(({ due }) => due > MONTH_END)
      const shares = sum(later.map(({ saving }) => saving.shouldHave))
      expect(missed + sum(thisMonth.map(whole)) + shares).toBe(shouldHave.amount)
    }),
  )

  it('never changes what to set aside each month when all that was missed is paid at once', () => {
    let several = 0
    inEvery((history, random) => {
      const all = withPriceChanges(history, random)
      const before = setAside(all, TODAY)
      for (const { bill: one, dues, owed } of missedOf(before.dues)) {
        if (dues.length > 1) several++
        const paid = topUp(missedOfBill(before.dues, one.id), owed.amount)
        const after = setAside({ ...all, payments: [...all.payments, paid] }, TODAY)
        expect(after.monthly, one.id).toEqual(before.monthly)
        expect(after.shouldHave.amount, one.id).toBe(
          before.shouldHave.amount - sum(dues.map(whole)),
        )
        expect(missedOf(after.dues).some(({ bill: other }) => other.id === one.id)).toBe(false)
      }
    })()
    // The histories do have what this is about.
    expect(several).toBeGreaterThan(20)
  })

  it('loses nothing that was paid towards what was missed, whatever changes in between', () => {
    const happened = { paid: 0, settled: 0, deleted: 0, moved: 0, priced: 0 }
    inEvery((history, random) => {
      let all = withPriceChanges(history, random)
      for (const { bill: one, owed } of missedOf(setAside(all, TODAY).dues)) {
        const billNow = () => all.recurring.find(({ id }) => id === one.id) ?? one
        const leftNow = () =>
          missedOf(setAside(all, TODAY).dues).find((missed) => missed.bill.id === one.id)
        const often = () =>
          termsAt(billNow(), all.payments, nextComing(billNow(), all.payments, TODAY)).everyMonths
        const mine = new Map<string, number>()
        let expected = owed.amount
        for (let step = 0; step < 6; step++) {
          const missed = leftNow()
          const { monthly } = setAside(all, TODAY)
          const what = random(6)
          if (what < 2 && missed) {
            const nothingLeft = random(4) === 0
            const amount = 1 + random(missed.owed.amount)
            const paid = topUp(missed, amount, nothingLeft, `${one.id} top-up ${step}`)
            all = { ...all, payments: [...all.payments, { ...paid, createdAt: 100 + step }] }
            const counted = amount + (paid.waived?.amount ?? 0)
            mine.set(paid.id, counted)
            expected -= counted
            expect(setAside(all, TODAY).monthly).toEqual(monthly)
            happened[nothingLeft ? 'settled' : 'paid']++
          } else if (what === 2 && mine.size > 0) {
            const id = [...mine.keys()][random(mine.size)]
            all = { ...all, payments: all.payments.filter((payment) => payment.id !== id) }
            expected += mine.get(id ?? '') ?? 0
            mine.delete(id ?? '')
            happened.deleted++
          } else if (
            what === 3 &&
            missed &&
            missed.dues.every((one) => one.everyMonths === often())
          ) {
            // Those still missed cost the new price, less what was paid of the oldest.
            const price = money(1 + random(5_000_000))
            const paid = sum(missed.dues.map(({ price }) => price)) - missed.owed.amount
            const due = nextComing(billNow(), all.payments, TODAY)
            const terms = { amount: price, everyMonths: often() }
            const how = random(2) === 0 ? 'new' : 'fix'
            const edited = withComing(billNow(), all.payments, due, terms, how, TODAY)
            const recurring = all.recurring.map((other) => (other.id === one.id ? edited : other))
            if (edited === billNow()) continue
            all = { ...all, recurring }
            expected = Math.max(0, price.amount * missed.dues.length - paid)
            // What a lower price leaves over is not owed again when a payment goes.
            if (price.amount * missed.dues.length < paid) break
            happened.priced++
          } else if (what > 3) {
            const due = nextComing(billNow(), all.payments, TODAY)
            const { amount, everyMonths } = termsAt(billNow(), all.payments, due)
            const next = random(2) === 0 ? due : `2027-0${1 + random(9)}-${10 + random(18)}`
            const terms = { amount, everyMonths: [everyMonths, 1, 3, 12][random(4)] ?? 1 }
            const how = random(2) === 0 ? 'new' : 'fix'
            const edited = withComing(billNow(), all.payments, next, terms, how, TODAY)
            const recurring = all.recurring.map((other) => (other.id === one.id ? edited : other))
            all = { ...all, recurring }
            happened.moved++
          }
          expect(leftNow()?.owed.amount ?? 0, `${one.id} step ${step}`).toBe(expected)
        }
      }
    })()
    // The histories do have what this is about.
    for (const times of Object.values(happened)) expect(times).toBeGreaterThan(50)
  })

  it(
    'gives the same figures however the records are stored',
    inEvery((all) => {
      const reversed = {
        recurring: [...all.recurring].reverse(),
        payments: [...all.payments].reverse(),
        settings: all.settings,
      }
      const figures = (records: RecordSet) => {
        const { monthly, shouldHave, dues } = setAside(records, TODAY)
        return { monthly, shouldHave, dues: dues.map(({ bill: one, due }) => [one.id, due]) }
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
      }
    }),
  )

  it('asks the whole price by the month before it is due, however the bill was changed', () => {
    for (let seed = 1; seed <= HISTORIES; seed++) {
      const random = randomFrom(seed)
      const dayOf = (month: number) =>
        `${2027 + Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}-15`
      const anyTerms = () => ({
        amount: money(1 + random(5_000_000)),
        everyMonths: [1, 2, 6, 12][random(4)] ?? 1,
      })
      let dueMonth = 2 + random(11)
      const isPaid = random(2) === 0
      const firstDue = dayOf(isPaid ? 0 : dueMonth)
      let one = bill('one', { startDate: dayOf(0), firstDue, ...anyTerms() })
      // The payment sets a price of its own, which the one saved for costs too.
      const price = { months: dueMonth, setsPrice: true, everyMonths: 12 }
      const paid = { billId: 'one', date: firstDue, due: firstDue, ...price }
      const payments = isPaid ? [payment('p', { ...paid, amount: anyTerms().amount })] : []
      let asked = 0
      let askedBefore = 0
      let ended = false
      for (let month = 0; month < dueMonth; month++) {
        for (let edits = Math.max(0, random(4) - 1); edits > 0; edits--) {
          const today = dayOf(month)
          const terms = random(2) ? anyTerms() : termsAt(one, payments, dayOf(dueMonth))
          if (random(2)) dueMonth = month + 1 + random(12)
          one = withComing(one, payments, dayOf(dueMonth), terms, 'new', today, ended)
          // Ended now and then, and always going on again by the month before it is due.
          ended = month + 1 < dueMonth && random(4) === 0
          one = withEnd(one, payments, ended ? today : null, today)
          askedBefore = asked
        }
        if (ended && month + 1 === dueMonth) {
          const terms = termsAt(one, payments, dayOf(dueMonth))
          const again = withComing(one, payments, dayOf(dueMonth), terms, 'new', dayOf(month), true)
          one = withEnd(again, payments, null, dayOf(month))
          askedBefore = asked
        }
        const all = { recurring: [one], payments, settings: [] }
        asked += setAside(all, dayOf(month)).monthly.amount
      }
      const whole = termsAt(one, payments, dayOf(dueMonth)).amount.amount
      // Months that are over may have asked more than a price lowered since.
      expect(asked, `History ${seed}`).toBe(Math.max(whole, askedBefore))
    }
  })

  it(
    'shows a due date as unpaid again when its payment goes, also after the next one moved',
    inEvery((all, random) => {
      for (const one of all.recurring.filter(({ deletedAt }) => deletedAt === null)) {
        const going = { ...one, endDate: null }
        const newest = lastPayment(going, all.payments)
        if (!newest) continue
        const coming = nextComing(going, all.payments, TODAY)
        const next = `2027-${10 + random(3)}-15`
        const terms = termsAt(going, all.payments, coming)
        const moved = withComing(going, all.payments, next, terms, 'new', TODAY)
        const without = all.payments.filter(({ id }) => id !== newest.id)
        const { dues } = setAside({ ...all, recurring: [moved], payments: without }, TODAY)
        expect(dues.map(({ due }) => due)).toContain(newest.due)
      }
    }),
  )

  it(
    'keeps every price when only the next due date moves within its month, there and back',
    inEvery((all, random) => {
      for (const one of all.recurring.filter(({ deletedAt }) => deletedAt === null)) {
        const payments = all.payments.filter(
          ({ billId, deletedAt }) => billId === one.id && deletedAt === null,
        )
        const due = nextDue(one, payments)
        const next = `${due.slice(0, 8)}${10 + random(18)}`
        const move = (bill: Recurring, from: string, to: string) =>
          withNext(bill, payments, from, to, termsAt(bill, payments, from), 'new', TODAY)
        /** The prices of the due dates from one on, for as long as others were set before. */
        const prices = (bill: Recurring, from: string) =>
          duesCovered(bill, payments, { due: from, months: 36 }).map(({ terms }) => terms)
        const moved = move(one, due, next)
        expect(prices(moved, next)).toEqual(prices(one, due))
        expect(prices(move(moved, next, due), due)).toEqual(prices(one, due))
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
