import { describe, expect, it } from 'vitest'
import { bill, deleted, payment, records } from '../testData.ts'
import { missedOf, missedWithout, paidTooMuch } from './missed.ts'
import { money } from './money.ts'
import type { Payment, Recurring } from './records.ts'
import { nextComing, setAside, termsAt, withComing } from './recurring.ts'
import { topUpOf } from './topUps.ts'

const TODAY = '2026-12-18'

/** 300.000 a month, missed in September, October and November: 900.000. */
const internet = bill('internet', {
  name: 'Internet',
  startDate: '2026-06-01',
  firstDue: '2026-09-20',
  amount: money(300_000),
  everyMonths: 1,
})

const planOf = (one: Recurring, payments: Payment[], today = TODAY) =>
  setAside(records({ recurring: [one], payments }), today)
const missedIn = (one: Recurring, payments: Payment[], today = TODAY) =>
  missedOf(planOf(one, payments, today).dues)[0]

/** What is left, and the due dates it is for. */
const left = (one: Recurring, payments: Payment[], today = TODAY) => {
  const missed = missedIn(one, payments, today)
  return [missed?.owed.amount ?? 0, ...(missed?.dues.map(({ due }) => due.slice(5)) ?? [])]
}

/** The payments with one more, towards all that is missed then. */
function pay(
  one: Recurring,
  payments: Payment[],
  amount: number,
  { nothingLeft = false, date = TODAY, id = `${payments.length}` } = {},
): Payment[] {
  const missed = missedIn(one, payments, date)
  if (!missed) throw new Error('Nothing is missed')
  const towards = topUpOf(missed, nothingLeft ? missed.owed.amount - amount : 0)
  const fields = { billId: one.id, note: one.name, date, amount: money(amount) }
  return [...payments, payment(id, { ...fields, ...towards, createdAt: payments.length + 1 })]
}

const edit = (
  one: Recurring,
  payments: Payment[],
  change: {
    next?: string
    amount?: number
    everyMonths?: number
    how?: 'new' | 'fix'
    today?: string
    restarts?: boolean
  },
) => {
  const { today = TODAY, restarts } = change
  const due = nextComing(one, payments, today)
  const now = termsAt(one, payments, due)
  const terms = {
    amount: change.amount === undefined ? now.amount : money(change.amount),
    everyMonths: change.everyMonths ?? now.everyMonths,
  }
  return withComing(one, payments, change.next ?? due, terms, change.how ?? 'new', today, restarts)
}
const comingOf = (one: Recurring, payments: Payment[]) =>
  planOf(one, payments)
    .dues.filter(({ overdue }) => !overdue)
    .map(({ due, everyMonths }) => [due, everyMonths])

/** A payment of one or more months made on time. */
const onTime = (one: Recurring, due: string, months = one.everyMonths, amount = 300_000) =>
  payment(`on time ${due}`, {
    billId: one.id,
    note: one.name,
    date: due,
    due,
    months,
    amount: money(amount),
  })

const first = pay(internet, [], 100_000)
const second = pay(internet, first, 300_000)

describe('paying 900.000 that was missed bit by bit', () => {
  it('takes each payment off what is left, the oldest first', () => {
    expect(left(internet, [])).toEqual([900_000, '09-20', '10-20', '11-20'])
    expect(left(internet, first)).toEqual([800_000, '09-20', '10-20', '11-20'])
    expect(left(internet, second)).toEqual([500_000, '10-20', '11-20'])
    const third = pay(internet, second, 450_000)
    expect(left(internet, third)).toEqual([50_000, '11-20'])
    expect(left(internet, pay(internet, third, 50_000))).toEqual([0])
  })

  it('needs less by what was paid, and asks the same each month', () => {
    const figures = (payments: Payment[]) => {
      const { monthly, shouldHave } = planOf(internet, payments)
      return [monthly.amount, shouldHave.amount]
    }
    expect(figures([])).toEqual([300_000, 1_500_000])
    expect(figures(first)).toEqual([300_000, 1_400_000])
    expect(figures(second)).toEqual([300_000, 1_100_000])
    expect(figures(pay(internet, second, 500_000))).toEqual([300_000, 600_000])
  })

  it('needs exactly as much less as was paid, also with a buffer, which is only for what is coming', () => {
    const buffered = { ...internet, buffer: 10 }
    const target = (payments: Payment[]) => planOf(buffered, payments).shouldHave.amount
    // 900.000 missed, and 330.000 for each of December and January.
    expect(target([])).toBe(1_560_000)
    expect(target(first)).toBe(1_460_000)
  })

  it('can also be cleared by an end date before it, and stays missed for as long as it is not', () => {
    expect(left({ ...internet, endDate: '2026-10-31' }, [])).toEqual([600_000, '09-20', '10-20'])
    expect(left(internet, first, '2027-12-18')[0]).toBe(300_000 * 15 - 100_000)
  })

  it('is cleared for less when nothing is left to pay, at the same price', () => {
    const settled = pay(internet, second, 450_000, { nothingLeft: true })
    expect(settled.at(-1)?.waived).toEqual(money(50_000))
    expect(left(internet, settled)).toEqual([0])
    expect(planOf(internet, settled).dues[0]?.price).toEqual(money(300_000))
    // Nothing at all, for a month that was never owed.
    expect(left(internet, pay(internet, [], 0, { nothingLeft: true }))).toEqual([0])
  })

  it('is cleared by more than what is left, which pays nothing of the next one', () => {
    const more = pay(internet, second, 700_000)
    expect(left(internet, more)).toEqual([0])
    expect(comingOf(internet, more)[0]).toEqual(['2026-12-20', 1])
  })

  it('adds a month missed since', () => {
    expect(left(internet, first, '2026-12-21')).toEqual([
      1_100_000,
      '09-20',
      '10-20',
      '11-20',
      '12-20',
    ])
  })

  it('owes again what a deleted payment paid, also one before nothing was left', () => {
    const without = (payments: Payment[], index: number) =>
      payments.map((one, at) => (at === index ? { ...one, ...deleted } : one))
    expect(left(internet, without(second, 0))[0]).toBe(600_000)
    expect(left(internet, without(second, 1))[0]).toBe(800_000)
    const settled = pay(internet, second, 450_000, { nothingLeft: true })
    expect(left(internet, without(settled, 1))[0]).toBe(300_000)
  })

  it('counts a payment of each of two devices, and says when both paid all of it', () => {
    const [other] = pay(internet, [], 200_000, { id: 'phone' })
    if (!other) throw new Error('No payment')
    expect(left(internet, [...first, other])[0]).toBe(600_000)
    expect(left(internet, [other, ...first])[0]).toBe(600_000)
    const all = (id: string) => pay(internet, [], 900_000, { id })
    const both = records({ recurring: [internet], payments: [...all('a'), ...all('b')] })
    expect(left(internet, both.payments)).toEqual([0])
    expect(paidTooMuch(both)).toEqual(['Internet: 900.000 more paid than was missed'])
    expect(paidTooMuch(records({ recurring: [internet], payments: second }))).toEqual([])
  })
})

describe('a new price while part of what was missed is paid', () => {
  it.each(['new', 'fix'] as const)('counts for what is not cleared yet (%s)', (how) => {
    expect(left(edit(internet, second, { amount: 350_000, how }), second)[0]).toBe(600_000)
    expect(left(edit(internet, second, { amount: 250_000, how }), second)[0]).toBe(400_000)
  })

  it('never brings back what was cleared', () => {
    const all = pay(internet, second, 500_000)
    expect(left(edit(internet, all, { amount: 350_000, how: 'fix' }), all)).toEqual([0])
  })

  it('takes what is paid too much of one off the next', () => {
    // 100.000 of October. At 80.000 it is cleared, with 20.000 for November.
    expect(left(edit(internet, second, { amount: 80_000 }), second)).toEqual([60_000, '11-20'])
  })
})

describe('changing what is coming, while part of what was missed is paid', () => {
  const missed = [500_000, '10-20', '11-20']

  it('moves only the next due date', () => {
    expect(nextComing(internet, second, TODAY)).toBe('2026-12-20')
    const moved = edit(internet, second, { next: '2027-01-05' })
    expect(left(moved, second)).toEqual(missed)
    expect(comingOf(moved, second)).toEqual([['2027-01-05', 1]])
  })

  it('changes only how often the next ones come, and their price', () => {
    const yearly = edit(internet, second, { everyMonths: 12, amount: 3_000_000 })
    expect(left(yearly, second)).toEqual(missed)
    expect(comingOf(yearly, second)).toEqual([
      ['2026-12-20', 12],
      ['2027-12-20', 12],
    ])
  })

  it('still counts payments, deletions and new prices after that', () => {
    const moved = edit(internet, second, { next: '2027-01-05' })
    const { monthly } = planOf(moved, second)
    const cleared = pay(moved, second, 500_000)
    expect(left(moved, cleared)).toEqual([0])
    expect(planOf(moved, cleared).monthly).toEqual(monthly)
    expect(left(moved, first)).toEqual([800_000, '09-20', '10-20', '11-20'])
    expect(left(moved, [])).toEqual([900_000, '09-20', '10-20', '11-20'])
    expect(left(edit(moved, second, { amount: 350_000 }), second)[0]).toBe(600_000)
    // Moved again, once another was missed.
    const again = edit(moved, second, { next: '2027-02-10' })
    expect(left(again, second)).toEqual(missed)
    expect(left(again, second, '2027-02-11')).toEqual([800_000, '10-20', '11-20', '02-10'])
  })
})

describe('what was due before, once what is coming changed', () => {
  const monthly = (firstDue: string) => bill('monthly', { ...internet, id: 'monthly', firstDue })

  it('clears one that falls in the months of a payment from before it moved', () => {
    const phone = monthly('2026-12-05')
    const paid = [onTime(phone, '2026-12-05')]
    const moved = edit(phone, paid, { next: '2026-12-28', today: '2026-12-06' })
    const missedOn = '2026-12-29'
    expect(left(moved, paid, missedOn)).toEqual([300_000, '12-28'])
    const cleared = pay(moved, paid, 300_000, { date: missedOn })
    expect(left(moved, cleared, missedOn)).toEqual([0])
    expect(paidTooMuch(records({ recurring: [moved], payments: cleared }))).toEqual([])
  })

  it('keeps those missed after a yearly one was paid and it became monthly', () => {
    const yearly = bill('yearly', { ...internet, id: 'yearly', everyMonths: 12 })
    const now = edit(yearly, [], { everyMonths: 1, next: '2026-12-20' })
    const paid = pay(now, [], 300_000)
    const later = '2027-01-22'
    expect(left(now, paid, later)).toEqual([600_000, '12-20', '01-20'])
    const moved = edit(now, paid, { next: '2027-02-25', today: later })
    expect(left(moved, paid, later)).toEqual([600_000, '12-20', '01-20'])
  })

  it('keeps one missed after a yearly payment, moved into its months, when it moves again', () => {
    const yearly = bill('yearly', { ...internet, firstDue: '2026-06-10', everyMonths: 12 })
    const paid = [onTime(yearly, '2026-06-10')]
    const moved = edit(yearly, paid, { next: '2027-03-10' })
    const later = '2027-03-11'
    expect(left(moved, paid, later)).toEqual([300_000, '03-10'])
    const again = edit(moved, paid, { next: '2028-05-01', today: later })
    expect(left(again, paid, later)).toEqual([300_000, '03-10'])
  })

  it('makes a month due again when a payment made on time is deleted', () => {
    const paid = [onTime(internet, '2026-09-20')]
    const yearly = edit(internet, paid, { everyMonths: 12 })
    expect(left(yearly, paid)).toEqual([600_000, '10-20', '11-20'])
    expect(left(yearly, [])).toEqual([900_000, '09-20', '10-20', '11-20'])
  })

  it('has nothing due between the end of a bill and when it starts again', () => {
    const paid = [onTime(internet, '2026-09-20', 2)]
    const ended = { ...internet, endDate: '2026-10-31' }
    for (const next of ['2026-12-20', '2027-01-05']) {
      const again = { ...edit(ended, paid, { next, restarts: true }), endDate: null }
      expect(left(again, paid)).toEqual([0])
      expect(comingOf(again, paid)[0]).toEqual([next, 1])
    }
  })

  it('stays due on the 31st when only how often it comes changes in a short month', () => {
    const last = monthly('2027-01-31')
    const today = '2027-02-10'
    const quarterly = edit(last, [], { everyMonths: 3, today })
    const dues = planOf(quarterly, [], '2027-07-01').dues.map(({ due }) => due)
    expect(dues).toEqual(['2027-01-31', '2027-02-28', '2027-05-31', '2027-08-31'])
    // Chosen, the day is the one it is due on.
    const chosen = edit(quarterly, [], { next: '2027-03-15', today })
    expect(planOf(chosen, [], '2027-05-01').dues.map(({ due }) => due)).toEqual([
      '2027-01-31',
      '2027-03-15',
      '2027-06-15',
    ])
  })
})

describe('correcting or merging payments', () => {
  it('corrects one against what it was for, and not what was missed since', () => {
    const settled = pay(internet, second, 450_000, { nothingLeft: true })
    const last = settled.at(-1)
    if (!last) throw new Error('No payment')
    const all = records({ recurring: [internet], payments: settled })
    const without = missedWithout(all, last, '2026-12-21')
    expect(without?.missed.owed).toEqual(money(800_000))
    expect(without?.itsOwn).toEqual(money(500_000))
  })

  it('never pays one missed since, also when a lower price or another device leaves some over', () => {
    const one = { ...internet, firstDue: '2026-11-20' }
    const paid = pay(one, [], 250_000)
    const today = '2026-12-21'
    expect(left(one, paid, today)).toEqual([350_000, '11-20', '12-20'])
    const lower = edit(one, paid, { amount: 200_000, today })
    expect(left(lower, paid, today)).toEqual([200_000, '12-20'])
    const twice = ['a', 'b'].flatMap((id) => pay(internet, [], 900_000, { id }))
    expect(left(internet, twice, today)).toEqual([300_000, '12-20'])
  })

  it('counts all of a payment once an earlier one is deleted', () => {
    const more = pay(internet, first, 1_000_000)
    expect(left(internet, more.slice(1))).toEqual([0])
  })

  it('says what two devices paid too much between them, whichever came first', () => {
    const part = pay(internet, [], 300_000, { id: 'part' })
    const all = pay(internet, [], 900_000, { id: 'all' })
    for (const [a, b] of [
      [part, all],
      [all, part],
    ] as const) {
      const payments = [...a, ...b.map((one) => ({ ...one, createdAt: 9 }))]
      expect(paidTooMuch(records({ recurring: [internet], payments }))).toEqual([
        'Internet: 300.000 more paid than was missed',
      ])
    }
    // On one device it was known when it was paid.
    const more = pay(internet, first, 1_000_000)
    expect(paidTooMuch(records({ recurring: [internet], payments: more }))).toEqual([])
  })
})

describe('a price that changed, and then something else', () => {
  const LATER = '2026-12-21'
  const lower = (payments: Payment[], today = TODAY) =>
    edit(internet, payments, { amount: 200_000, today })
  const paid250 = pay(internet, [], 250_000)

  it('keeps the new price when what is coming moves', () => {
    const raised = edit(internet, second, { amount: 350_000 })
    expect(left(raised, second)[0]).toBe(600_000)
    expect(left(edit(raised, second, { next: '2027-01-05' }), second)[0]).toBe(600_000)
    expect(left(edit(raised, second, { everyMonths: 12 }), second)[0]).toBe(600_000)
    const lowered = lower(paid250)
    expect(left(lowered, paid250)[0]).toBe(350_000)
    expect(left(edit(lowered, paid250, { next: '2027-01-05' }), paid250)[0]).toBe(350_000)
    const cleared = pay(lowered, paid250, 350_000)
    expect(left(edit(lowered, cleared, { next: '2027-01-05' }), cleared)).toEqual([0])
    for (const how of ['new', 'fix'] as const) {
      expect(left(edit(lowered, cleared, { amount: 350_000, how }), cleared), how).toEqual([0])
    }
  })

  it('takes a payment that is corrected at the new price, up or down', () => {
    const one = { ...internet, firstDue: '2026-11-20' }
    const paid = pay(one, [], 250_000)
    const lowered = edit(one, paid, { amount: 200_000, today: LATER })
    expect(left(lowered, pay(lowered, [], 260_000, { date: LATER }), LATER)[0]).toBe(140_000)
    expect(left(lowered, pay(lowered, [], 240_000, { date: LATER }), LATER)[0]).toBe(160_000)
  })

  it('adds up what two devices paid, one of them at a lower price', () => {
    const lowered = lower([])
    const other = pay(lowered, [], 200_000, { id: 'other' })
    expect(left(lowered, [...paid250, ...other])[0]).toBe(150_000)
    expect(left(lowered, [...other, ...paid250])[0]).toBe(150_000)
  })

  it('follows a payment that set the price and is corrected, also once what is coming moved', () => {
    const sets = (amount: number) => [
      { ...onTime(internet, '2026-09-20', 1, amount), setsPrice: true },
    ]
    const moved = edit(internet, sets(350_000), { next: '2027-01-05' })
    expect(left(moved, sets(350_000))[0]).toBe(700_000)
    expect(left(moved, sets(300_000))[0]).toBe(600_000)
  })
})

it('keeps a month cleared with older ones when what is coming moves', () => {
  const today = '2026-12-21'
  const dearer = edit(internet, [], { amount: 350_000 })
  const all = pay(dearer, [], 1_400_000, { date: today })
  expect(left(dearer, all, today)).toEqual([0])
  const moved = edit(dearer, all, { next: '2027-01-25', today })
  expect(left(moved, all, today)).toEqual([0])
  expect(left(moved, all, '2027-01-26')).toEqual([350_000, '01-25'])
  expect(paidTooMuch(records({ recurring: [moved], payments: all }))).toEqual([])
})

it('can still edit a month paid ahead once that payment is deleted', () => {
  const all = pay(internet, [], 900_000)
  const ahead = [...all, onTime(internet, '2026-12-20', 12, 3_600_000)]
  const moved = edit(internet, ahead, { next: '2027-12-25' })
  expect(comingOf(moved, ahead)).toEqual([['2027-12-25', 1]])
  // Only December stays paid.
  const shorter = [...all, onTime(internet, '2026-12-20', 1)]
  expect(nextComing(moved, shorter, TODAY)).toBe('2027-01-20')
  expect(comingOf(moved, shorter)).toEqual([['2027-01-20', 1]])
  const yearly = edit(moved, shorter, { everyMonths: 12, amount: 3_000_000 })
  expect(planOf(yearly, shorter, '2027-03-01').dues.map(({ due }) => due)).toEqual([
    '2027-01-20',
    '2028-01-20',
  ])
  expect(left(yearly, shorter)).toEqual([0])
})

it('leaves out a month after the end when a bill starts again, also one that was kept', () => {
  const moved = edit(internet, [], { next: '2027-01-05' })
  const ended = { ...moved, endDate: '2026-10-31' }
  expect(left(ended, [])[0]).toBe(600_000)
  const again = { ...edit(ended, [], { next: '2027-02-05', restarts: true }), endDate: null }
  expect(left(again, [])).toEqual([600_000, '09-20', '10-20'])
})

it('asks the same each month whether an old month is paid or not', () => {
  const all = pay(internet, [], 900_000)
  const yearly = edit(internet, all, { everyMonths: 12, amount: 3_000_000 })
  const paid = [...all, onTime(yearly, '2026-12-20', 12, 3_000_000)]
  const moved = edit(yearly, paid, { next: '2027-06-10', today: '2026-12-20' })
  const asked = (payments: Payment[]) => planOf(moved, payments, '2027-01-10').monthly.amount
  expect(asked(paid)).toBe(500_000)
  expect(asked(paid.slice(1))).toBe(500_000)
})
