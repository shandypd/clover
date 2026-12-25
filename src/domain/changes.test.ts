import { describe, expect, it } from 'vitest'
import { BillLife } from '../testData.ts'
import { clearedBy, correctable, coverings } from './changes.ts'
import { comingAt } from './dues.ts'
import { money } from './money.ts'

const TODAY = '2026-12-25'
const priced = (amount: number, due: string, everyMonths = 1) => ({
  amount: money(amount),
  due,
  everyMonths,
})

/** 300.000 a month, with November and December missed on 25 December. */
const internet = () => new BillLife(priced(300_000, '2026-11-20'), '2026-11-01')

/** 2.400.000 a year, added in June for next June, so 200.000 a month from June to May. */
const carTax = (amount = 2_400_000) => new BillLife(priced(amount, '2027-06-10', 12), '2026-06-01')

describe('the agreed example: Internet, missed twice', () => {
  it('a penalty, a wrong payment, its correction, and the rest paid by someone else', () => {
    const life = internet()
    expect(life.left(TODAY)).toBe(600_000)
    life.correctLeft(TODAY, 650_000)
    const paid = life.pay(TODAY, { amount: 40_000 })
    expect(life.left(TODAY)).toBe(610_000)
    life.correct(TODAY, paid, { amount: 400_000 })
    expect(life.dues(TODAY)).toEqual([
      ['2026-12-20', 250_000],
      ['2027-01-20', 300_000],
    ])
    life.pay(TODAY, { amount: 0, clears: true })
    expect(life.dues(TODAY)).toEqual([['2027-01-20', 300_000]])
    life.edit(TODAY, { amount: money(350_000) })
    expect(life.dues(TODAY)).toEqual([['2027-01-20', 350_000]])
  })

  it('a new price leaves what was missed as it was', () => {
    const life = internet()
    life.pay(TODAY, { amount: 400_000 })
    life.edit(TODAY, { amount: money(350_000) })
    expect(life.dues(TODAY)).toEqual([
      ['2026-12-20', 200_000],
      ['2027-01-20', 350_000],
    ])
  })
})

describe('paying what was missed', () => {
  it('needs less by what was paid, and asks the same this month', () => {
    const life = internet()
    expect(life.figures(TODAY)).toEqual([300_000, 900_000])
    life.pay(TODAY, { amount: 100_000 })
    expect(life.figures(TODAY)).toEqual([300_000, 800_000])
  })

  it('never pays the next one with more than is left', () => {
    const life = internet()
    life.pay(TODAY, { amount: 1_000_000 })
    expect(life.dues(TODAY)).toEqual([['2027-01-20', 300_000]])
    // Nor one missed later.
    expect(life.left('2027-01-25')).toBe(300_000)
  })

  it('owes again what a deleted payment paid, also an old one after the rest was cleared', () => {
    const life = internet()
    const first = life.pay(TODAY, { amount: 100_000 })
    life.pay(TODAY, { amount: 50_000, clears: true })
    expect(life.left(TODAY)).toBe(0)
    life.delete('2026-12-28', first)
    expect(life.dues('2026-12-28')).toEqual([
      ['2026-11-20', 100_000],
      ['2027-01-20', 300_000],
    ])
  })

  it('corrects a cleared one against what it was for, and not what was missed since', () => {
    const life = internet()
    const paid = life.pay(TODAY, { amount: 0, clears: true })
    const later = '2027-01-25'
    const saved = life.books.payments.find(({ id }) => id === paid)!
    const { owed, itsOwn } = correctable(life.on(later), saved, later)
    expect([owed, itsOwn]).toEqual([money(900_000), money(600_000)])
    life.correct(later, paid, { amount: 200_000, clears: true })
    expect(life.left(later)).toBe(300_000)
    expect(clearedBy(life.books.payments[0]!)).toBe(400_000)
  })

  it('stays as it was when only its date is corrected', () => {
    const life = internet()
    const paid = life.pay(TODAY, { amount: 700_000 })
    life.correct('2027-01-25', paid, { date: '2026-12-24' })
    expect(life.left('2027-01-25')).toBe(300_000)
  })
})

describe('what is left to pay, corrected', () => {
  it('goes down from the newest one, and never below what was paid', () => {
    const life = internet()
    life.pay(TODAY, { amount: 350_000 })
    life.correctLeft(TODAY, 100_000)
    expect(life.left(TODAY)).toBe(100_000)
    const more = internet()
    more.correctLeft(TODAY, 200_000)
    expect(more.dues(TODAY)).toEqual([
      ['2026-11-20', 200_000],
      ['2027-01-20', 300_000],
    ])
  })

  it('is not cleared this way, since a payment can be taken back', () => {
    expect(() => internet().correctLeft(TODAY, 0)).toThrow('tick Nothing left to pay')
  })
})

describe('a new price', () => {
  it('fixing a mistake after 6 months: the rest is spread, so all of it is there in time', () => {
    const life = carTax(1_200_000)
    expect(life.figures('2026-11-30')).toEqual([100_000, 600_000])
    life.edit('2026-12-10', { amount: money(2_400_000) })
    expect(life.figures('2026-12-10')).toEqual([300_000, 900_000])
    expect(life.figures('2027-05-31')).toEqual([300_000, 2_400_000])
  })

  it('edited twice, each month keeps what it asked', () => {
    const life = carTax(3_600_000)
    // June to August ask 300.000 each, and then 3.900.000 over 9 months.
    life.edit('2026-09-01', { amount: money(4_800_000) })
    expect(life.figures('2026-09-01')).toEqual([433_334, 1_333_334])
    life.edit('2026-09-20', { amount: money(3_600_000) })
    expect(life.figures('2026-09-20')).toEqual([300_000, 1_200_000])
  })

  it('lowered below what was asked, asks nothing more', () => {
    const life = carTax()
    life.edit('2026-12-10', { amount: money(1_000_000) })
    expect(life.figures('2026-12-10')).toEqual([0, 1_000_000])
  })

  it('leaves a payment made ahead as it was', () => {
    const life = carTax()
    life.pay('2026-12-10')
    life.edit('2026-12-10', { amount: money(3_600_000) })
    expect(life.books.dues.map(({ amount }) => amount.amount)).toEqual([2_400_000, 3_600_000])
  })
})

describe('another date, or another how often', () => {
  it('moved earlier, the months left ask the rest. Moved later, what was asked still counts', () => {
    const earlier = carTax()
    earlier.edit('2026-12-10', { due: '2027-03-10' })
    // 1.200.000 was asked by November. December to February ask the rest.
    expect(earlier.figures('2026-12-10')).toEqual([400_000, 1_600_000])
    const later = carTax()
    later.edit('2026-12-10', { due: '2027-12-10' })
    expect(later.figures('2026-12-10')).toEqual([100_000, 1_300_000])
  })

  it('leaves what was missed as it was, also when that is paid later', () => {
    const life = internet()
    life.edit(TODAY, { due: '2027-02-05', everyMonths: 3, amount: money(850_000) })
    expect(life.dues(TODAY)).toEqual([
      ['2026-11-20', 300_000],
      ['2026-12-20', 300_000],
      ['2027-02-05', 850_000],
    ])
    const before = life.figures(TODAY)[0]
    life.pay(TODAY)
    expect(life.figures(TODAY)[0]).toBe(before)
    life.pay('2027-02-05')
    expect(life.dues('2027-02-05')).toEqual([['2027-05-05', 850_000]])
  })

  it('stays due on the 31st through an edit in a short month, until another date is chosen', () => {
    const life = new BillLife(priced(100, '2027-01-31'), '2027-01-01')
    life.pay('2027-01-31')
    life.edit('2027-02-01', { amount: money(200) })
    life.pay('2027-02-28')
    expect(life.dues('2027-02-28')).toEqual([['2027-03-31', 200]])
    life.edit('2027-03-01', { due: '2027-03-15' })
    life.pay('2027-03-15')
    expect(life.dues('2027-03-15')).toEqual([['2027-04-15', 200]])
  })

  it('stays between the due dates before and after it', () => {
    const life = new BillLife(priced(100, '2026-12-28'), '2026-12-01')
    const december = life.pay('2026-12-25')
    life.pay('2026-12-25')
    life.delete('2026-12-25', december)
    expect(() => life.edit('2026-12-25', { due: '2027-01-28' })).toThrow(
      'Next due must be before 28 Jan, which is already paid',
    )
    life.edit('2026-12-25', { due: '2027-01-05' })
    expect(life.dues('2026-12-25')).toEqual([['2027-01-05', 100]])
    expect(() => internet().edit(TODAY, { due: '2026-12-20' })).toThrow('which was missed')
  })

  it('moved after paying, the one paid is due again when that payment goes', () => {
    const life = internet()
    const paid = life.pay('2026-11-20')
    life.edit('2026-11-21', { due: '2027-01-05' })
    life.delete('2026-11-22', paid)
    expect(life.dues('2026-11-22')).toEqual([
      ['2026-11-20', 300_000],
      ['2027-01-05', 300_000],
    ])
  })
})

describe('an end', () => {
  it('asks nothing while it is ended, and nothing was due in between once it goes on', () => {
    const life = internet()
    life.pay('2026-11-20')
    life.edit('2026-11-25', { endDate: '2026-11-25' })
    expect(life.dues('2027-03-01')).toEqual([])
    life.edit('2027-03-01', { endDate: null, due: '2027-04-10' })
    expect(life.dues('2027-03-01')).toEqual([['2027-04-10', 300_000]])
    expect(life.figures('2027-03-01')).toEqual([300_000, 300_000])
  })

  it('keeps what was asked before it, for the due date it goes on with', () => {
    const life = carTax()
    // 600.000 by August.
    life.edit('2026-09-10', { endDate: '2026-09-10' })
    life.edit('2026-12-10', { endDate: null })
    expect(life.figures('2026-12-10')).toEqual([300_000, 900_000])
  })

  it('still owes what was missed before it, and not after it', () => {
    const life = internet()
    life.edit(TODAY, { endDate: '2026-12-01' })
    expect(life.dues(TODAY)).toEqual([['2026-11-20', 300_000]])
  })
})

describe('a payment that sets the price', () => {
  it('is corrected with it, and goes when it is deleted', () => {
    const life = internet()
    const paid = life.pay('2026-11-20', { amount: 3_000_000, setsPrice: true })
    expect(life.dues('2026-11-20')).toEqual([['2026-12-20', 3_000_000]])
    life.correct('2026-11-20', paid, { amount: 330_000 })
    expect(life.dues('2026-11-20')).toEqual([['2026-12-20', 330_000]])
    life.delete('2026-11-20', paid)
    expect(life.dues('2026-11-20')).toEqual([
      ['2026-11-20', 300_000],
      ['2026-12-20', 300_000],
    ])
  })

  it('also corrects those missed since that took its price, and none paid at another', () => {
    const life = internet()
    const paid = life.pay('2026-11-20', { amount: 3_000_000, setsPrice: true })
    expect(life.left(TODAY)).toBe(3_000_000)
    life.correct(TODAY, paid, { amount: 300_000 })
    expect(life.dues(TODAY)).toEqual([
      ['2026-12-20', 300_000],
      ['2027-01-20', 300_000],
    ])
  })

  it('leaves a price changed since alone', () => {
    const life = internet()
    const paid = life.pay('2026-11-20', { amount: 3_000_000, setsPrice: true })
    life.edit('2026-11-21', { amount: money(400_000) })
    life.correct('2026-11-22', paid, { amount: 330_000 })
    expect(life.dues('2026-11-22')).toEqual([['2026-12-20', 400_000]])
  })

  it('for a year saves for the next one like it from now on', () => {
    const life = new BillLife(priced(300_000, '2026-12-22'), '2026-12-22')
    const paid = life.pay('2026-12-22', { months: 12, amount: 3_000_000, setsPrice: true })
    expect(life.figures('2026-12-22')).toEqual([250_000, 250_000])
    expect(life.figures('2027-10-10')).toEqual([250_000, 2_750_000])
    life.delete('2026-12-22', paid)
    expect(life.dues('2026-12-22')).toEqual([
      ['2026-12-22', 300_000],
      ['2027-01-22', 300_000],
    ])
  })

  it('raised by one made late, the months before keep what they asked', () => {
    const life = new BillLife(priced(6_000_000, '2027-05-15', 12), '2027-01-01', '2026-05-15')
    life.pay('2027-06-03', { amount: 6_300_000 })
    life.edit('2027-06-03', { amount: money(6_300_000) })
    // May asked 500.000, and the 11 months after it ask 5.800.000.
    expect(life.figures('2027-06-03')).toEqual([527_273, 1_027_273])
  })
})

describe('a price of nothing', () => {
  it('is refused, or every later due date would count as paid', () => {
    const life = internet()
    const free = { amount: 0, setsPrice: true }
    expect(() => life.pay('2026-11-20', free)).toThrow('Enter an amount above 0')
    const paid = life.pay('2026-11-20', { amount: 250_000, setsPrice: true })
    expect(() => life.correct('2026-11-20', paid, { amount: 0 })).toThrow('Enter an amount above 0')
    // Shared over a year it rounds to nothing.
    const little = { amount: 1, months: 12 }
    expect(() => life.correct('2026-11-20', paid, little)).toThrow('price must be above 0')
  })
})

describe('a payment deleted later', () => {
  it('that was for a year and set the price, makes every month since due again', () => {
    const life = new BillLife(priced(100, '2025-10-20'), '2025-10-01')
    const year = life.pay('2025-10-20', { months: 12, amount: 1_000, setsPrice: true })
    expect(life.dues('2026-11-05')[0]).toEqual(['2026-10-20', 1_000])
    life.delete('2026-11-05', year)
    const dues = life.dues('2026-12-05')
    expect(dues).toHaveLength(16)
    expect(dues.every(([, left]) => left === 100)).toBe(true)
    expect(dues.slice(-3).map(([due]) => due)).toEqual(['2026-11-20', '2026-12-20', '2027-01-20'])
  })

  it('that set the price, keeps the date that the next one was moved to', () => {
    const life = new BillLife(priced(100, '2026-12-20'), '2026-12-01')
    const paid = life.pay('2026-12-18', { amount: 120, setsPrice: true })
    life.edit('2026-12-18', { due: '2027-03-20' })
    life.delete('2026-12-18', paid)
    expect(life.dues('2026-12-18')).toEqual([
      ['2026-12-20', 100],
      ['2027-03-20', 100],
    ])
  })

  it('from before the bill was added, corrected: saving counts from then', () => {
    const life = new BillLife(priced(1_200_000, '2027-03-15', 12), TODAY, '2026-03-15')
    expect(life.figures(TODAY)).toEqual([100_000, 1_000_000])
    const { id } = life.books.payments[0]!
    life.correct(TODAY, id, { date: '2026-11-15' })
    expect(life.figures(TODAY)).toEqual([300_000, 600_000])
    expect(life.dues(TODAY)).toEqual([['2027-03-15', 1_200_000]])
  })

  it('from before the bill was added, owes nothing that was never due here', () => {
    const life = new BillLife(priced(1_200, '2027-03-15', 12), TODAY, '2026-03-15')
    life.delete(TODAY, life.books.payments[0]!.id)
    expect(life.dues(TODAY)).toEqual([['2027-03-15', 1_200]])
  })
})

describe('how many months a payment is for', () => {
  const monthsOf = (life: BillLife, today: string) => {
    const books = life.on(today)
    return coverings(books, comingAt(books, today)).map(({ months }) => months)
  }

  it('is one due date or more, up to the usual longer ones', () => {
    expect(monthsOf(internet(), '2026-11-10')).toEqual([1, 2, 3, 6, 12, 24, 36])
    expect(monthsOf(carTax(), TODAY)).toEqual([12, 24, 36])
    expect(monthsOf(new BillLife(priced(1, '2027-01-01', 5), TODAY), TODAY)).toEqual([5, 10])
  })

  it('is corrected up to one already paid, and those it covered no more are due again', () => {
    const life = internet()
    const first = life.pay('2026-11-10', { months: 3 })
    life.pay('2026-11-10')
    const saved = life.books.payments.find(({ id }) => id === first)!
    const { coverings: choices } = correctable(life.on('2026-11-10'), saved, '2026-11-10')
    expect(choices.map(({ months }) => months)).toEqual([1, 2, 3])
    expect(() => life.correct('2026-11-10', first, { months: 6 })).toThrow('Another payment')
    life.correct('2026-11-10', first, { months: 1, amount: 300_000 })
    expect(life.dues('2026-11-10')).toEqual([['2026-12-20', 300_000]])
  })

  it('keeps the price a month when a payment that set it covered more', () => {
    const life = internet()
    const paid = life.pay('2026-11-20', { amount: 330_000, setsPrice: true })
    life.correct('2026-11-20', paid, { amount: 990_000, months: 3 })
    expect(life.dues('2026-11-20')).toEqual([['2027-02-20', 330_000]])
    expect(life.books.bill.everyMonths).toBe(1)
  })
})
