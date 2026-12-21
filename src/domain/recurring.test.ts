import { describe, expect, it } from 'vitest'
import { bill, deleted, payment, records } from '../testData.ts'
import { money, type Money } from './money.ts'
import { monthAt, periodRange } from './period.ts'
import type { Payment, Recurring } from './records.ts'
import {
  amountFor,
  nextDue,
  perMonth,
  setAside,
  termsAt,
  withMonths,
  withNext,
  withTerms,
} from './recurring.ts'

const five = (amount: number) => Array.from({ length: 5 }, () => amount)

const TODAY = '2026-12-18'

const internet = bill('internet', {
  name: 'Internet',
  firstDue: '2026-12-20',
  amount: money(400_000),
  everyMonths: 1,
})
const water = bill('water', {
  name: 'Water',
  firstDue: '2027-01-10',
  amount: money(300_000),
  everyMonths: 2,
})
const insurance = bill('insurance', { firstDue: '2027-03-10', amount: money(3_600_000) })
const carTax = bill('carTax')

const paid = (one: Recurring, due: string, overrides: Partial<Payment> = {}, months?: number) =>
  payment(`${one.id} ${due}`, {
    date: TODAY,
    amount: termsAt(one, [], due).amount,
    billId: one.id,
    due,
    months: months ?? termsAt(one, [], due).everyMonths,
    setsPrice: false,
    note: one.name,
    ...overrides,
  })

const plan = (recurring: Recurring[], payments: Payment[] = []) => records({ recurring, payments })

describe('next due', () => {
  it('counts from the due date, not from the day paid, and comes back when a payment goes', () => {
    const early = paid(carTax, '2027-05-15')
    expect(nextDue(carTax, [early])).toBe('2028-05-15')
    expect(nextDue(carTax, [{ ...early, ...deleted }])).toBe('2027-05-15')
  })

  it('keeps the last day of the month through a short one', () => {
    const rent = bill('rent', { firstDue: '2027-01-31', everyMonths: 1 })
    const january = paid(rent, '2027-01-31')
    const february = paid(rent, '2027-02-28')
    expect(nextDue(rent, [january])).toBe('2027-02-28')
    expect(nextDue(rent, [january, february])).toBe('2027-03-31')
  })

  it('is an older one again when its payment goes, and later ones stay paid', () => {
    const december = { ...paid(internet, '2026-12-20'), ...deleted }
    const january = paid(internet, '2027-01-20')
    expect(nextDue(internet, [december, january])).toBe('2026-12-20')
    const all = plan([internet], [december, january])
    expect(setAside(all, TODAY).dues.map(({ due }) => due)).toEqual(['2026-12-20', '2027-02-20'])
  })

  it('moves a year ahead when a year is paid at once', () => {
    expect(nextDue(internet, [paid(internet, '2026-12-20', {}, 12)])).toBe('2027-12-20')
  })
})

describe('set aside', () => {
  const all = [internet, water, insurance, carTax]

  it('asks each month for the share of what is coming, and what should be saved by now', () => {
    const result = setAside(plan(all), TODAY)
    expect(result.dues.map(({ due, usual, target }) => [due, usual.amount, target.amount])).toEqual(
      [
        ['2026-12-20', 0, 400_000],
        ['2027-01-10', 150_000, 150_000],
        ['2027-01-20', 400_000, 0],
        ['2027-03-10', 300_000, 2_700_000],
        ['2027-05-15', 500_000, 3_500_000],
      ],
    )
    expect(result.usual).toEqual(money(1_350_000))
    expect(result.target).toEqual(money(6_750_000))
  })

  it('stays the same when a bill due this month is paid', () => {
    const payment = paid(internet, '2026-12-20')
    expect(setAside(plan(all, [payment]), TODAY).usual).toEqual(money(1_350_000))
  })

  it('pauses after a year paid at once', () => {
    const year = paid(internet, '2026-12-20', { amount: money(4_000_000) }, 12)
    const result = setAside(plan(all, [year]), TODAY)
    expect(result.usual).toEqual(money(950_000))
    const ahead = result.dues.find((one) => one.bill.id === 'internet')
    expect(ahead).toMatchObject({ due: '2027-12-20', paidAhead: true, notYet: true })
  })

  it('lists every missed payment', () => {
    const missed = bill('missed', { ...internet, id: 'missed', firstDue: '2026-10-20' })
    const { dues, usual } = setAside(plan([missed]), TODAY)
    expect(dues.map(({ due, overdue }) => [due, overdue])).toEqual([
      ['2026-10-20', true],
      ['2026-11-20', true],
      ['2026-12-20', false],
      ['2027-01-20', false],
    ])
    expect(usual).toEqual(money(400_000))
  })

  it('is not paid ahead when only the first due date is far off', () => {
    const far = bill('far', { firstDue: '2028-05-15' })
    expect(setAside(plan([far]), TODAY).dues[0]).toMatchObject({
      notYet: true,
      paidAhead: false,
    })
  })

  it('stops after the end', () => {
    const ending = { ...internet, endDate: '2026-12-31' }
    expect(setAside(plan([ending]), TODAY).dues).toHaveLength(1)
  })

  describe('worked example: Netflix every month and a yearly car tax, on 20 December', () => {
    const DAY = '2026-12-20'
    const netflix = bill('netflix', {
      name: 'Netflix',
      startDate: '2026-12-01',
      firstDue: '2026-12-15',
      amount: money(186_000),
      everyMonths: 1,
    })
    const yearlyTax = bill('car', {
      name: 'Car tax',
      startDate: '2026-12-01',
      firstDue: '2027-06-15',
      amount: money(2_400_000),
      everyMonths: 12,
    })
    const paidOn15 = payment('netflix paid', {
      date: '2026-12-15',
      amount: money(186_000),
      billId: 'netflix',
      due: '2026-12-15',
      months: 1,
      note: 'Netflix',
    })

    it('sets aside 186.000 and 200.000 each month', () => {
      expect(setAside(plan([netflix, yearlyTax]), DAY).usual).toEqual(money(386_000))
      // Saved in another order.
      expect(setAside(plan([yearlyTax, netflix]), DAY).usual).toEqual(money(386_000))
    })

    it('stays at 386.000 once Netflix is paid, which is next due on 15 January', () => {
      const result = setAside(plan([netflix, yearlyTax], [paidOn15]), DAY)
      expect(result.usual).toEqual(money(386_000))
      expect(nextDue(netflix, [paidOn15])).toBe('2027-01-15')
      expect(result.dues.map(({ bill, due }) => [bill.name, due])).toEqual([
        ['Netflix', '2027-01-15'],
        ['Car tax', '2027-06-15'],
      ])
    })

    it('shows Netflix missed while it is unpaid', () => {
      const [first] = setAside(plan([netflix, yearlyTax]), DAY).dues
      expect(first).toMatchObject({ due: '2026-12-15', overdue: true })
    })

    it('sets aside 200.000 with only the car tax', () => {
      expect(setAside(plan([yearlyTax]), DAY).usual).toEqual(money(200_000))
    })
  })
})

describe('a new price', () => {
  const dearer = withTerms(
    carTax,
    [],
    '2027-05-15',
    { amount: money(6_600_000), everyMonths: 12 },
    'new',
    TODAY,
  )

  it('is set aside each month', () => {
    expect(setAside(plan([carTax]), TODAY).usual).toEqual(money(500_000))
    expect(setAside(plan([dearer]), TODAY).usual).toEqual(money(550_000))
  })

  describe('of a bill not due yet', () => {
    const NOVEMBER = '2026-11-10'
    const car = bill('car', {
      startDate: '2026-09-01',
      firstDue: '2027-01-20',
      amount: money(2_400_000),
    })
    const yearly = (amount: number) => ({ amount: money(amount), everyMonths: 12 })
    /** The share of a month that its price comes to, from October to March. */
    const shares = (one: Recurring) =>
      [9, 10, 11, 12, 13, 14].map(
        (index) => perMonth(termsAt(one, [], periodRange(monthAt(2026 * 12 + index)).last)).amount,
      )
    const edit = (
      one: Recurring,
      to: { amount: Money; everyMonths: number },
      how: 'new' | 'fix' = 'new',
      { today = NOVEMBER, next = '2027-01-20' } = {},
    ) => withNext(one, [], '2027-01-20', next, to, how, today)
    const raised = edit(car, yearly(3_600_000))

    it('counts from this month on', () => {
      expect(shares(raised)).toEqual([200_000, 300_000, 300_000, 300_000, 300_000, 300_000])
      expect(setAside(plan([raised]), NOVEMBER).dues[0]).toMatchObject({
        monthly: money(300_000),
        usual: money(300_000),
      })
    })

    it('is replaced by another in the same month, and kept for its months by a later one', () => {
      expect(shares(edit(raised, yearly(4_800_000)))).toEqual([200_000, ...five(400_000)])
      expect(edit(raised, yearly(2_400_000))).toEqual(car)
      const later = edit(raised, yearly(4_800_000), 'new', { today: '2026-12-05' })
      expect(shares(later)).toEqual([200_000, 300_000, ...five(400_000).slice(1)])
    })

    it('is corrected from the month it began in', () => {
      const fixed = edit(raised, yearly(4_800_000), 'fix', { today: '2026-12-05' })
      expect(shares(fixed)).toEqual([200_000, ...five(400_000)])
    })

    it('counts from this month on when the date moves too', () => {
      for (const next of ['2026-12-28', '2027-03-20']) {
        const both = edit(car, yearly(3_600_000), 'new', { next })
        expect(shares(both), next).toEqual([200_000, ...five(300_000)])
        // Moving only the date keeps what each month counts.
        expect(shares(edit(raised, yearly(3_600_000), 'new', { next })), next).toEqual(
          shares(raised),
        )
      }
    })

    it('follows how often it comes', () => {
      const twice = edit(car, { amount: money(2_400_000), everyMonths: 6 })
      expect(shares(twice)).toEqual([200_000, ...five(400_000)])
      const monthly = edit(car, { amount: money(250_000), everyMonths: 1 })
      expect(shares(monthly)).toEqual([200_000, ...five(250_000)])
    })

    it('starts at a missed payment, also when that changes a month that is over', () => {
      const missed = { ...car, firstDue: '2026-11-28' }
      const price = yearly(3_600_000)
      const raisedLate = withTerms(missed, [], '2026-11-28', price, 'new', '2026-12-05')
      expect(shares(raisedLate)).toEqual([200_000, ...five(300_000)])
    })

    it('leaves a payment made ahead as it was, with the months before it', () => {
      for (const setsPrice of [false, true]) {
        const early = payment('early', {
          date: NOVEMBER,
          amount: money(3_000_000),
          billId: car.id,
          due: '2027-01-20',
          months: 12,
          setsPrice,
        })
        const next = '2028-01-20'
        const after = withNext(car, [early], next, next, yearly(3_600_000), 'new', NOVEMBER)
        expect(termsAt(after, [early], '2027-01-20').amount).toEqual(money(2_400_000))
        expect(termsAt(after, [early], next).amount).toEqual(money(3_600_000))
      }
    })
  })

  it('stays planned when something else is edited', () => {
    const later = { ...dearer, firstDue: '2026-05-15' }
    expect(withNext(later, [], '2026-05-15', '2026-05-15', carTax, 'new', TODAY)).toEqual(later)
  })

  it('is the one corrected when its date moves back too', () => {
    const terms = { amount: money(6_700_000), everyMonths: 12 }
    expect(withNext(dearer, [], '2027-05-15', '2027-05-10', terms, 'fix', TODAY)).toEqual({
      ...carTax,
      firstDue: '2027-05-10',
      changes: [{ from: '2026-12-01', ...terms, setAt: expect.any(Number) as number }],
    })
  })

  it('wins over every older one, also one from a clock that ran ahead', () => {
    const ahead = Date.parse('2090-01-01')
    const january = paid(internet, '2027-01-20', {
      amount: money(500_000),
      createdAt: ahead,
      setsPrice: true,
    })
    const price = { amount: money(450_000), everyMonths: 1 }
    const changed = { from: '2027-01-20', amount: money(420_000), everyMonths: 1, setAt: ahead }
    const before = [
      { one: { ...internet, firstDue: '2027-01-20' }, due: '2027-02-20', payments: [january] },
      { one: { ...internet, changes: [changed] }, due: '2027-02-20', payments: [] },
      // An older one is due again, so the payment's price is for later than the one edited.
      { one: internet, due: '2026-12-20', payments: [january] },
    ]
    for (const { one, due, payments } of before) {
      for (const how of ['new', 'fix'] as const) {
        const edited = withTerms(one, payments, due, price, how, TODAY)
        expect(termsAt(edited, payments, due), how).toEqual(price)
        expect(termsAt(edited, payments, '2027-06-20'), how).toEqual(price)
      }
    }
  })

  it('can be taken back', () => {
    expect(withTerms(dearer, [], '2027-05-15', carTax, 'new', TODAY)).toEqual(carTax)
  })
})

describe('correcting the months of a payment', () => {
  const due = internet.firstDue
  const pays = (amount: number, setsPrice: boolean) =>
    paid(internet, due, { amount: money(amount), setsPrice })
  /** What is due after it, once it covers other months, with the amount that fits them. */
  const after = (payment: ReturnType<typeof pays>, months: number) => {
    const all = records({ recurring: [internet], payments: [payment] })
    const amount = amountFor(payment, months, all)
    const corrected = { ...payment, amount, ...withMonths(payment, months) }
    const next = nextDue(internet, [corrected])
    return { amount, next, terms: termsAt(internet, [corrected], next) }
  }

  it('fills in the usual price, and leaves the bill as it was', () => {
    expect(after(pays(400_000, false), 3)).toEqual({
      amount: money(1_200_000),
      next: '2027-03-20',
      terms: { amount: money(400_000), everyMonths: 1 },
    })
  })

  it('keeps the price that the payment set, and how often the bill comes', () => {
    expect(after(pays(450_000, true), 3)).toEqual({
      amount: money(1_350_000),
      next: '2027-03-20',
      terms: { amount: money(450_000), everyMonths: 1 },
    })
  })

  it('changes nothing when the months stay', () => {
    const payment = pays(410_000, true)
    expect(withMonths(payment, 1)).toBe(payment)
    const { amount } = payment
    expect(after(pays(410_000, false), 1).amount).toEqual(amount)
  })
})

describe('the share of a month', () => {
  it('rounds up', () => {
    expect(perMonth({ amount: money(4_000_000), everyMonths: 12 })).toEqual(money(333_334))
  })
})
