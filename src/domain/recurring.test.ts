import { describe, expect, it } from 'vitest'
import { bill, deleted, payment, records } from '../testData.ts'
import { money, type Money } from './money.ts'
import { monthAt, periodRange } from './period.ts'
import type { Payment, Recurring } from './records.ts'
import {
  amountFor,
  biggestAsks,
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
  it('lists every missed payment and counts each in full, and the next saves as if paid', () => {
    const missed = bill('missed', { ...internet, id: 'missed', firstDue: '2026-10-20' })
    const { dues, monthly, shouldHave } = setAside(plan([missed]), TODAY)
    expect(dues.map(({ due, overdue }) => [due, overdue])).toEqual([
      ['2026-10-20', true],
      ['2026-11-20', true],
      ['2026-12-20', false],
      ['2027-01-20', false],
    ])
    // October, November and December in full, and January's share from December.
    expect(monthly).toEqual(money(400_000))
    expect(shouldHave).toEqual(money(1_600_000))
  })

  it('pauses after a year paid at once, until the month before the next one', () => {
    const year = paid(internet, '2026-12-20', { amount: money(4_000_000) }, 12)
    const { dues, monthly } = setAside(plan([internet], [year]), TODAY)
    expect(monthly).toEqual(money(0))
    expect(dues[0]).toMatchObject({ due: '2027-12-20', saving: { from: '2027-11-01' } })
  })

  it('stops after the end', () => {
    const ending = { ...internet, endDate: '2026-12-31' }
    expect(setAside(plan([ending]), TODAY).dues).toHaveLength(1)
    const ended = { ...internet, endDate: '2026-12-01' }
    expect(setAside(plan([ended]), TODAY)).toMatchObject({ dues: [], shouldHave: money(0) })
  })

  it('names the last day of this month', () => {
    expect(setAside(plan([]), TODAY).monthEnd).toBe('2026-12-31')
  })

  describe('worked examples, on 21 December 2026', () => {
    const DAY = '2026-12-21'
    const netflix = bill('netflix', {
      name: 'Netflix',
      startDate: '2026-12-01',
      firstDue: '2026-12-15',
      amount: money(186_000),
      everyMonths: 1,
    })
    const netflixPaid = payment('netflix paid', {
      date: '2026-12-15',
      amount: money(186_000),
      billId: 'netflix',
      due: '2026-12-15',
      months: 1,
    })
    const newCarTax = bill('car', {
      name: 'Car tax',
      startDate: DAY,
      firstDue: '2027-06-15',
      amount: money(2_400_000),
      everyMonths: 12,
    })
    const insurance = bill('insurance', {
      name: 'Insurance',
      startDate: '2026-01-10',
      firstDue: '2026-03-01',
      amount: money(3_000_000),
      everyMonths: 12,
    })
    const insurancePaid = payment('insurance paid', {
      date: '2026-03-01',
      amount: money(3_000_000),
      billId: 'insurance',
      due: '2026-03-01',
      months: 12,
    })
    const figures = (recurring: Recurring[], payments: Payment[] = [], day = DAY) => {
      const { monthly, shouldHave } = setAside(plan(recurring, payments), day)
      return [monthly.amount, shouldHave.amount]
    }
    const savingOf = (one: Recurring, payments: Payment[] = []) =>
      setAside(plan([one], payments), DAY).dues[0]?.saving

    it('1. Netflix paid on 15 December saves its price in December', () => {
      expect(savingOf(netflix, [netflixPaid])).toMatchObject({
        from: '2026-12-01',
        until: '2026-12-31',
        share: money(186_000),
      })
      expect(figures([netflix], [netflixPaid])).toEqual([186_000, 186_000])
    })

    it('2. a car tax added today saves over the 6 months before June', () => {
      expect(savingOf(newCarTax)).toMatchObject({
        from: '2026-12-01',
        until: '2027-05-31',
        share: money(400_000),
      })
      expect(figures([newCarTax])).toEqual([400_000, 400_000])
    })

    it('3. insurance paid in March saves from then, 10 of 12 months by December', () => {
      expect(savingOf(insurance, [insurancePaid])).toMatchObject({
        from: '2026-03-01',
        until: '2027-02-28',
        share: money(250_000),
      })
      expect(figures([insurance], [insurancePaid])).toEqual([250_000, 2_500_000])
    })

    it('adds the three up, in any order, and two of them when stopped halfway', () => {
      const payments = [netflixPaid, insurancePaid]
      expect(figures([netflix, newCarTax, insurance], payments)).toEqual([836_000, 3_086_000])
      expect(figures([insurance, newCarTax, netflix], [...payments].reverse())).toEqual([
        836_000, 3_086_000,
      ])
      expect(figures([netflix, newCarTax], [netflixPaid])).toEqual([586_000, 586_000])
    })

    it('4. a missed Netflix adds its price to what to have, and January saves as if it were paid', () => {
      expect(figures([netflix, newCarTax])).toEqual([586_000, 772_000])
    })

    it('5. rounds each month up, and the last takes what is left, so they add up to the price', () => {
      const quarterly = bill('quarterly', {
        startDate: DAY,
        firstDue: '2027-03-10',
        amount: money(1_000_000),
        everyMonths: 3,
      })
      expect(savingOf(quarterly)).toMatchObject({ until: '2027-02-28', share: money(333_334) })
      expect(figures([quarterly])).toEqual([333_334, 333_334])
      // 333.334, then what is left over two months, then what is left.
      expect(figures([quarterly], [], '2027-01-31')).toEqual([333_333, 666_667])
      expect(figures([quarterly], [], '2027-02-28')).toEqual([333_333, 1_000_000])
    })

    it('6. a car tax paid two years ahead starts saving a year before its next due', () => {
      const ahead = bill('car', { ...newCarTax, startDate: '2026-01-10', firstDue: '2026-06-15' })
      const twoYears = payment('two years', {
        date: '2026-06-15',
        amount: money(4_800_000),
        billId: 'car',
        due: '2026-06-15',
        months: 24,
      })
      expect(savingOf(ahead, [twoYears])).toMatchObject({
        from: '2027-06-01',
        until: '2028-05-31',
      })
      expect(figures([ahead], [twoYears])).toEqual([0, 0])
    })
  })
})

describe('worked examples of the rules of 21 December 2026', () => {
  const yearly = (amount: number) => ({ amount: money(amount), everyMonths: 12 })
  const monthlyFigures = (recurring: Recurring[], payments: Payment[], day: string) => {
    const { monthly, shouldHave } = setAside(plan(recurring, payments), day)
    return [monthly.amount, shouldHave.amount]
  }

  describe('A. a price that changes while saving', () => {
    const car = bill('car', {
      name: 'Car tax',
      startDate: '2026-12-21',
      firstDue: '2027-06-15',
      ...yearly(3_600_000),
    })
    const JANUARY = '2027-01-10'
    const raised = withTerms(car, [], car.firstDue, yearly(4_200_000), 'new', JANUARY)

    it('keeps what December asked, and spreads the rest over the months left', () => {
      expect(monthlyFigures([raised], [], JANUARY)).toEqual([720_000, 1_320_000])
      expect(monthlyFigures([raised], [], '2027-02-10')).toEqual([720_000, 2_040_000])
      expect(monthlyFigures([raised], [], '2027-05-31')).toEqual([720_000, 4_200_000])
    })

    it('in the other order, a price set in December asks the same every month', () => {
      const early = withTerms(car, [], car.firstDue, yearly(4_200_000), 'new', '2026-12-21')
      expect(monthlyFigures([early], [], '2026-12-21')).toEqual([700_000, 700_000])
      expect(monthlyFigures([early], [], JANUARY)).toEqual([700_000, 1_400_000])
      expect(monthlyFigures([early], [], '2027-05-31')).toEqual([700_000, 4_200_000])
    })

    it('stopped halfway, on 10 January before the change, January asks the old share', () => {
      expect(monthlyFigures([car], [], JANUARY)).toEqual([600_000, 1_200_000])
    })
  })

  describe('B. paying never changes what to set aside each month', () => {
    const netflix = bill('netflix', {
      name: 'Netflix',
      startDate: '2026-11-01',
      firstDue: '2026-12-05',
      amount: money(186_000),
      everyMonths: 1,
    })
    const december = paid(netflix, '2026-12-05', { date: '2026-12-05' })
    const january = paid(netflix, '2027-01-05', { date: '2027-01-05' })

    it('saves for February in January while January is unpaid', () => {
      expect(monthlyFigures([netflix], [december], '2027-01-02')).toEqual([186_000, 372_000])
      expect(monthlyFigures([netflix], [december], '2027-01-05')).toEqual([186_000, 372_000])
    })

    it('asks the same each month once January is paid on its day', () => {
      expect(monthlyFigures([netflix], [december, january], '2027-01-05')).toEqual([
        186_000, 186_000,
      ])
    })
  })

  it('C. every missed payment counts in full, and the next saves from the last one', () => {
    const missed = bill('missed', {
      startDate: '2026-09-20',
      firstDue: '2026-10-05',
      amount: money(100_000),
      everyMonths: 1,
    })
    expect(monthlyFigures([missed], [], '2026-12-21')).toEqual([100_000, 400_000])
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
    // Saved from December to April.
    expect(setAside(plan([carTax]), TODAY).monthly).toEqual(money(1_200_000))
    expect(setAside(plan([dearer]), TODAY).monthly).toEqual(money(1_320_000))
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
      // Saved from September, when it was added, to December.
      expect(setAside(plan([raised]), NOVEMBER).dues[0]).toMatchObject({
        price: money(3_600_000),
        // September and October asked 600.000 each, so November and December share the rest.
        saving: { share: money(1_200_000), monthly: money(1_200_000) },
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

describe('a bill paid in the month after it was due', () => {
  /** Paid on its last due date, so that saving for the next one starts in that month. */
  const after = (lastDue: string, firstDue: string, amount: number, everyMonths: number) => {
    const one = bill('late', { startDate: lastDue, firstDue, amount: money(amount), everyMonths })
    const last = paid(one, lastDue, { date: lastDue })
    const figures = (today: string, ...payments: Payment[]) => {
      const { monthly, shouldHave } = setAside(records({ recurring: [one], payments }), today)
      return [monthly.amount, shouldHave.amount]
    }
    return { one, last, figures }
  }

  it('asks for no more than before, and needs only what was paid less', () => {
    const { one, last, figures } = after('2026-11-28', '2027-01-28', 600_000, 2)
    // Missed: all of it, and 300.000 for each of January and February towards the next.
    expect(figures('2027-02-02', last)).toEqual([300_000, 1_200_000])
    const late = paid(one, '2027-01-28', { date: '2027-02-02' })
    expect(figures('2027-02-02', last, late)).toEqual([300_000, 600_000])
  })

  it('keeps a yearly bill at a twelfth, also months later', () => {
    const { one, last, figures } = after('2026-01-20', '2027-01-20', 1_200_000, 12)
    const late = paid(one, '2027-01-20', { date: '2027-03-10' })
    expect(figures('2027-03-10', last, late)).toEqual([100_000, 300_000])
    expect(figures('2027-04-10', last, late)).toEqual([100_000, 400_000])
  })

  it('counts nothing for months before a payment made before the bill was added', () => {
    // Added on 22 December, last paid on the 10th, for a year up to 15 June.
    const one = bill('added', {
      startDate: '2026-12-22',
      firstDue: '2027-06-15',
      amount: money(2_400_000),
      everyMonths: 12,
    })
    const last = paid(one, '2026-06-15', { date: '2026-12-10' })
    const all = records({ recurring: [one], payments: [last] })
    // Six months are left, December to May.
    const { monthly, shouldHave } = setAside(all, '2026-12-22')
    expect([monthly.amount, shouldHave.amount]).toEqual([400_000, 400_000])
  })

  it('counts nothing for missed months that a payment for a whole year covers', () => {
    const one = bill('netflix', {
      startDate: '2026-09-20',
      firstDue: '2026-10-20',
      amount: money(100_000),
      everyMonths: 1,
    })
    const year = { date: '2026-12-18', amount: money(1_000_000), setsPrice: true }
    const all = records({ recurring: [one], payments: [paid(one, '2026-10-20', year, 12)] })
    // Next due in October 2027, so saved for from December to September.
    const { monthly, shouldHave } = setAside(all, '2026-12-18')
    expect([monthly.amount, shouldHave.amount]).toEqual([100_000, 100_000])
  })
})

describe('the bills that ask the most this month, on 18 December 2026', () => {
  const monthly = (id: string, name: string, amount: number, firstDue = '2026-12-20') =>
    bill(id, { name, firstDue, amount: money(amount), everyMonths: 1 })
  /** A yearly bill, last paid for the year up to its next due. */
  const yearly = (id: string, name: string, amount: number, lastDue: string) => {
    const one = bill(id, {
      name,
      startDate: lastDue,
      firstDue: lastDue,
      amount: money(amount),
    })
    return { one, last: paid(one, lastDue, { date: lastDue }) }
  }
  const car = yearly('car', 'Car tax', 3_600_000, '2026-06-15')
  const insurance = yearly('insurance', 'Insurance', 2_400_000, '2026-07-15')
  const others = [
    car.one,
    insurance.one,
    monthly('music', 'Music', 55_000),
    monthly('cloud', 'Cloud', 45_000),
  ]
  const lastPaid = [car.last, insurance.last]
  const card = (recurring: Recurring[], payments: Payment[]) => {
    const { dues, monthly: total } = setAside(plan(recurring, payments), TODAY)
    const { named, others: rest } = biggestAsks(dues)
    return {
      total: total.amount,
      named: named.map((ask) => [ask.bill.name, ask.monthly.amount]),
      others: rest && [rest.count, rest.monthly.amount],
    }
  }
  const usual = {
    total: 1_000_000,
    named: [
      ['Internet', 400_000],
      ['Car tax', 300_000],
      ['Insurance', 200_000],
    ],
    others: [2, 100_000],
  }

  it('names the three biggest and adds up the rest, however the records are stored', () => {
    const bills = [internet, ...others]
    expect(card(bills, lastPaid)).toEqual(usual)
    expect(card([...bills].reverse(), [...lastPaid].reverse())).toEqual(usual)
  })

  it('counts a bill with missed dues once, for what this month asks', () => {
    const behind = { ...internet, firstDue: '2026-10-20' }
    expect(card([behind, ...others], lastPaid)).toEqual(usual)
  })

  it('leaves out a bill whose saving pauses, and names all four that are left', () => {
    const ahead = paid(internet, '2026-12-20', { amount: money(1_200_000) }, 3)
    expect(card([internet, ...others], [...lastPaid, ahead])).toEqual({
      total: 600_000,
      named: [
        ['Car tax', 300_000],
        ['Insurance', 200_000],
        ['Music', 55_000],
        ['Cloud', 45_000],
      ],
      others: null,
    })
  })

  it('lists bills that ask the same by name, then by id', () => {
    const same = [
      monthly('b', 'Water', 100_000),
      monthly('c', 'Gas', 100_000),
      monthly('a', 'Water', 100_000),
    ]
    const { named } = biggestAsks(setAside(plan(same), TODAY).dues)
    expect(named.map((ask) => ask.bill.id)).toEqual(['c', 'a', 'b'])
  })
})

describe('the share of a month', () => {
  it('rounds up', () => {
    expect(perMonth({ amount: money(4_000_000), everyMonths: 12 })).toEqual(money(333_334))
  })
})
