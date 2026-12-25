import { describe, expect, it } from 'vitest'
import { bill, deleted, payment, records } from '../testData.ts'
import { money, type Money } from './money.ts'
import { monthAt, periodRange } from './period.ts'
import type { Payment, Recurring } from './records.ts'
import {
  amountFor,
  biggestAsks,
  countsFrom,
  nextDue,
  perMonth,
  setAside,
  termsAt,
  withComing,
  withEnd,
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

  describe('for later due dates, while an earlier one is unpaid again', () => {
    // 400.000 from the one after 5 January on, made known in December.
    const later = (everyMonths: number, from: string): Recurring => ({
      ...internet,
      firstDue: '2027-01-05',
      amount: money(300_000),
      everyMonths,
      changes: [{ from, knownFrom: '2026-12-24', amount: money(400_000), everyMonths, setAt: 5 }],
    })
    const prices = (one: Recurring, dues: string[]) =>
      dues.map((due) => termsAt(one, [], due).amount.amount)
    const move = (one: Recurring, next: string) => {
      const terms = { amount: money(300_000), everyMonths: one.everyMonths }
      return withNext(one, [], '2027-01-05', next, terms, 'new', '2026-12-24')
    }

    it('stays when only the next due date moves, and is saved for as before', () => {
      const one = later(1, '2027-02-05')
      for (const next of ['2027-01-07', '2027-01-03']) {
        const moved = move(one, next)
        const day = next.slice(8)
        expect(prices(moved, [next, `2027-02-${day}`, `2027-03-${day}`]), next).toEqual([
          300_000, 400_000, 400_000,
        ])
        for (const today of ['2026-12-24', '2027-01-02']) {
          const asks = (some: Recurring) => setAside(plan([some]), today).monthly
          expect(asks(moved), `${next} on ${today}`).toEqual(asks(one))
        }
        expect(setAside(plan([moved]), '2027-01-02').monthly).toEqual(money(400_000))
      }
    })

    it('counts for the same ones when they come every 3 months and move to another month', () => {
      const quarterly = later(3, '2027-04-05')
      const earlier = move(quarterly, '2026-12-28')
      expect(prices(earlier, ['2026-12-28', '2027-03-28'])).toEqual([300_000, 400_000])
      const after = move(quarterly, '2027-02-05')
      expect(prices(after, ['2027-02-05', '2027-05-05'])).toEqual([300_000, 400_000])
    })

    it('counts for the next one too once that is as late, and is not lost when it moves back', () => {
      for (const [one, next, following] of [
        [later(1, '2027-02-05'), '2027-03-05', ['2027-02-05', '2027-03-05']],
        [later(3, '2027-04-05'), '2027-05-05', ['2027-04-05', '2027-07-05']],
      ] as const) {
        const skipped = move(one, next)
        expect(prices(skipped, [next])).toEqual([400_000])
        const terms = termsAt(skipped, [], next)
        const back = withNext(skipped, [], next, '2027-01-05', terms, 'new', '2026-12-24')
        expect(prices(back, [...following])).toEqual([400_000, 400_000])
      }
    })

    it('stays when a payment set it', () => {
      const one = { ...internet, firstDue: '2026-10-05', amount: money(300_000) }
      const november = paid(one, '2026-11-05', { amount: money(400_000), setsPrice: true })
      expect(nextDue(one, [november])).toBe('2026-10-05')
      const terms = termsAt(one, [november], '2026-10-05')
      const moved = withNext(one, [november], '2026-10-05', '2026-12-05', terms, 'new', TODAY)
      for (const due of ['2026-12-05', '2027-01-05']) {
        expect(termsAt(moved, [november], due).amount).toEqual(money(400_000))
      }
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

describe('a new price counts from the month it was made known', () => {
  const PAID = '2026-12-22'
  const yearly = (amount: number) => ({ amount: money(amount), everyMonths: 12 })
  const tax = bill('tax', { startDate: PAID, firstDue: PAID, ...yearly(3_000_000) })
  const rent = bill('rent', { ...tax, id: 'rent', amount: money(300_000), everyMonths: 1 })
  /** Paid on its due date, at a price that is for the next ones too. */
  const setting = (one: Recurring, amount: number, overrides: Partial<Payment> = {}) =>
    paid(one, PAID, { date: PAID, amount: money(amount), setsPrice: true, ...overrides })
  const usual = paid(tax, PAID, { date: PAID })
  const edit = (
    one: Recurring,
    payments: Payment[],
    amount: number,
    today: string,
    how: 'new' | 'fix' = 'new',
  ) => {
    const due = nextDue(one, payments)
    return withNext(one, payments, due, due, yearly(amount), how, today)
  }
  const times = (count: number, amount: number) => Array.from({ length: count }, () => amount)

  /**
   * What each month asks from December 2026 on, as the page says at its end. `states` has the bill and
   * its payments from a month on. Each month must have what the one before had and what it asks.
   */
  const walk = (months: number, ...states: [string, Recurring, Payment[]][]) => {
    const asks: number[] = []
    for (let index = 0; index < months; index++) {
      const { last } = periodRange(monthAt(2026 * 12 + 11 + index))
      const [, one, payments] = states.findLast(([from]) => from <= last) ?? states[0] ?? []
      if (!one || !payments) throw new Error('No bill')
      const saved = setAside(plan([one], payments), last).dues.at(-1)?.saving
      asks.push(saved?.monthly.amount ?? 0)
      const asked = asks.reduce((sum, ask) => sum + ask, 0)
      expect(saved?.shouldHave.amount, last).toBe(asked)
    }
    return asks
  }
  const total = (asks: number[]) => asks.reduce((sum, ask) => sum + ask, 0)

  it('A. a monthly bill paid for a year asks the same every month of it', () => {
    const asks = walk(12, [PAID, rent, [setting(rent, 3_000_000, { months: 12 })]])
    expect(asks).toEqual(times(12, 250_000))
    expect(total(asks)).toBe(3_000_000)
  })

  it('B. a yearly bill paid at a higher price', () => {
    const asks = walk(12, [PAID, tax, [setting(tax, 3_600_000)]])
    expect(asks).toEqual(times(12, 300_000))
    expect(total(asks)).toBe(3_600_000)
  })

  const MARCH = '2027-03-10'
  const MAY = '2027-05-10'
  const raised = edit(tax, [usual], 3_600_000, MARCH)

  it('C. raised in the form while saving', () => {
    const asks = walk(12, [PAID, tax, [usual]], [MARCH, raised, [usual]])
    expect(asks).toEqual([...times(3, 250_000), ...times(6, 316_667), ...times(3, 316_666)])
    expect(total(asks)).toBe(3_600_000)
    // The due date already paid keeps its price.
    expect(termsAt(raised, [usual], PAID).amount).toEqual(money(3_000_000))
    expect(termsAt(raised, [usual], '2027-12-22').amount).toEqual(money(3_600_000))
  })

  it('D. raised by a payment made late', () => {
    const late = setting(tax, 3_600_000, { date: '2027-01-12' })
    const asks = walk(12, [PAID, tax, []], ['2027-01-12', tax, [late]])
    // While December is unpaid its price is owed too, so December counts the next one alone.
    expect(asks).toEqual([250_000, ...times(5, 304_546), ...times(6, 304_545)])
    expect(total(asks)).toBe(3_600_000)
  })

  it('raised by a payment recorded months after it was made', () => {
    const recorded = '2027-05-10'
    const createdAt = new Date(`${recorded}T12:00:00`).getTime()
    const late = setting(tax, 3_600_000, { date: PAID, createdAt })
    const asks = walk(12, [PAID, tax, []], [recorded, tax, [late]])
    // December to April asked for the old price, so 2.350.000 is left for 7 months.
    expect(asks).toEqual([...times(5, 250_000), ...times(2, 335_715), ...times(5, 335_714)])
    expect(total(asks)).toBe(3_600_000)
  })

  it('E. a monthly bill paid for 3 months', () => {
    const asks = walk(3, [PAID, rent, [setting(rent, 750_000, { months: 3 })]])
    expect(asks).toEqual(times(3, 250_000))
  })

  it('F. lowered in the form while saving', () => {
    const lowered = edit(tax, [usual], 2_400_000, MARCH)
    const asks = walk(12, [PAID, tax, [usual]], [MARCH, lowered, [usual]])
    expect(asks).toEqual([...times(3, 250_000), ...times(3, 183_334), ...times(6, 183_333)])
    expect(total(asks)).toBe(2_400_000)
  })

  it('edited twice, each month keeps what it asked', () => {
    const before = [...times(3, 250_000), ...times(2, 316_667)]
    const again = (amount: number) =>
      walk(
        12,
        [PAID, tax, [usual]],
        [MARCH, raised, [usual]],
        [MAY, edit(raised, [usual], amount, MAY), [usual]],
      )
    const higher = again(3_900_000)
    expect(higher).toEqual([...before, ...times(5, 359_524), ...times(2, 359_523)])
    expect(total(higher)).toBe(3_900_000)
    // Back to the first price: March and April still asked for more.
    const back = again(3_000_000)
    expect(back).toEqual([...before, ...times(2, 230_953), ...times(5, 230_952)])
    expect(total(back)).toBe(3_000_000)
  })

  it('edited twice in one month, only the last counts', () => {
    const first = edit(tax, [usual], 3_300_000, MARCH)
    const second = edit(first, [usual], 3_600_000, MARCH)
    const asks = (one: Recurring) => walk(12, [PAID, tax, [usual]], [MARCH, one, [usual]])
    expect(asks(second)).toEqual(asks(raised))
    expect(edit(first, [usual], 3_000_000, MARCH)).toEqual(tax)
  })

  it('edited in the month it was paid, it counts from that month', () => {
    const asks = walk(12, [PAID, edit(tax, [usual], 3_600_000, '2026-12-23'), [usual]])
    expect(asks).toEqual(times(12, 300_000))
  })

  it('edited after a payment set it, the months between keep the price of the payment', () => {
    const payments = [setting(tax, 3_600_000)]
    const later = edit(tax, payments, 4_200_000, MARCH)
    const asks = walk(12, [PAID, tax, payments], [MARCH, later, payments])
    expect(asks).toEqual([...times(3, 300_000), ...times(6, 366_667), ...times(3, 366_666)])
  })

  it('a mistake fixed corrects the months that counted it, and none before', () => {
    const { monthly, shouldHave } = setAside(
      plan([edit(raised, [usual], 3_900_000, MAY, 'fix')], [usual]),
      MAY,
    )
    // 3 months of 250.000, then 3.150.000 over 9 months.
    expect([monthly.amount, shouldHave.amount]).toEqual([350_000, 1_800_000])
    // The same for a price that a payment set, from the month of that payment.
    const payments = [setting(tax, 3_600_000)]
    const fixed = setAside(plan([edit(tax, payments, 3_900_000, MAY, 'fix')], payments), MAY)
    expect([fixed.monthly.amount, fixed.shouldHave.amount]).toEqual([325_000, 1_950_000])
  })

  it('moving the due date as well leaves what the months over asked', () => {
    for (const next of ['2027-12-10', '2027-12-28']) {
      const moved = withNext(raised, [usual], '2027-12-22', next, yearly(3_600_000), 'new', MAY)
      const asks = walk(12, [PAID, tax, [usual]], [MARCH, raised, [usual]], [MAY, moved, [usual]])
      expect(asks, next).toEqual([...times(3, 250_000), ...times(6, 316_667), ...times(3, 316_666)])
    }
  })

  it('moving the due date to a month that is over does not make the price known in it', () => {
    const dearer = edit(tax, [], 3_600_000, '2026-12-23')
    const next = '2026-11-28'
    const moved = withNext(dearer, [], PAID, next, yearly(3_600_000), 'new', '2026-12-24')
    const later = setAside(plan([moved]), '2026-12-24').dues.at(-1)
    // November asked 250.000, and 3.350.000 is left over 11 months.
    expect(later?.due).toBe('2027-11-28')
    expect(later?.saving.monthly).toEqual(money(304_546))
    expect(later?.saving.shouldHave).toEqual(money(554_546))
  })

  it('a payment that set it and is corrected or deleted corrects every month since', () => {
    const at = (payment: Payment) => {
      const due = setAside(plan([tax], [payment]), MARCH).dues.at(-1)
      return [due?.due, due?.saving.monthly.amount, due?.saving.shouldHave.amount]
    }
    const first = setting(tax, 3_600_000)
    expect(at(first)).toEqual(['2027-12-22', 300_000, 1_200_000])
    expect(at({ ...first, amount: money(3_900_000) })).toEqual(['2027-12-22', 325_000, 1_300_000])
    expect(at({ ...first, ...deleted })).toEqual(['2027-12-22', 250_000, 1_000_000])
  })

  it('names the first month that counts it', () => {
    const named = (due: string, everyMonths: number, today: string) =>
      periodRange(countsFrom(due, everyMonths, today)).first
    expect(named('2027-12-22', 12, MARCH)).toBe('2027-03-01')
    // December saves for a monthly bill due in January.
    expect(named('2027-01-20', 1, PAID)).toBe('2026-12-01')
    // Paid ahead, so that saving starts later.
    expect(named('2027-12-22', 1, MARCH)).toBe('2027-11-01')
    // Missed: that payment costs the new price too.
    expect(named('2027-01-20', 12, '2027-02-05')).toBe('2027-01-01')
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

  it('adds up each due date at its own price, when the price went up in between', () => {
    const gas = bill('gas', {
      firstDue: '2026-10-20',
      amount: money(300_000),
      everyMonths: 1,
      changes: [{ from: '2026-11-01', amount: money(400_000), everyMonths: 1, setAt: 1 }],
    })
    const both = paid(gas, '2026-10-20', { amount: money(700_000) }, 2)
    const amounts = (payment: Payment) =>
      [1, 2, 3].map((months) => amountFor(payment, months, plan([gas], [payment])).amount)
    expect(amounts(both)).toEqual([300_000, 700_000, 1_100_000])
    // One that sets the price costs the same each month, as it was paid.
    expect(amounts({ ...both, setsPrice: true })).toEqual([350_000, 700_000, 1_050_000])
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

describe('several missed payments caught up in one, on 18 December 2026', () => {
  const figures = (one: Recurring, ...payments: Payment[]) => {
    const { monthly, shouldHave } = setAside(plan([one], payments), TODAY)
    return [monthly.amount, shouldHave.amount]
  }

  it('asks the same each month for one that comes every 3 months, and needs only what is left', () => {
    const water = bill('water', {
      startDate: '2026-05-01',
      firstDue: '2026-07-10',
      amount: money(300_000),
      everyMonths: 3,
    })
    // July and October in full, and October to December for January.
    expect(figures(water)).toEqual([100_000, 900_000])
    const both = paid(water, '2026-07-10', { amount: money(600_000) }, 6)
    expect(figures(water, both)).toEqual([100_000, 300_000])
    expect(figures(water, paid(water, '2026-07-10'))).toEqual([100_000, 600_000])
  })

  it('saves from the month of the payment when that also covers a due date still to come', () => {
    const water = bill('water', {
      startDate: '2026-05-01',
      firstDue: '2026-07-10',
      amount: money(300_000),
      everyMonths: 3,
    })
    const ahead = paid(water, '2026-07-10', { amount: money(900_000) }, 9)
    // Next due on 10 April, so saved for from January.
    expect(figures(water, ahead)).toEqual([0, 0])
    const yearly = bill('yearly', {
      startDate: '2026-01-01',
      firstDue: '2026-03-10',
      amount: money(1_200_000),
      everyMonths: 12,
    })
    // Paid to March 2028, so nothing yet.
    expect(figures(yearly, paid(yearly, '2026-03-10', {}, 24))).toEqual([0, 0])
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

describe('a change of how often it comes or when it is due, while saving', () => {
  const yearly = bill('tax', {
    startDate: '2027-01-02',
    firstDue: '2027-10-10',
    amount: money(3_600_000),
    everyMonths: 12,
  })
  interface Edit {
    readonly month: number
    readonly due: string
    readonly amount?: number
    readonly every?: number
    readonly how?: 'new' | 'fix'
  }
  const dayIn2027 = (month: number) => `2027-${String(month).padStart(2, '0')}-15`
  /** What each month of 2027 asked, from January to the one before `end`, in thousands. */
  const asked = (one: Recurring, end: number, edits: readonly Edit[], payments: Payment[] = []) => {
    let edited = one
    return Array.from({ length: end - 1 }, (_, index) => {
      const today = dayIn2027(index + 1)
      for (const edit of edits.filter(({ month }) => month === index + 1)) {
        const { due, amount = 3_600_000, every = 12, how = 'new' } = edit
        const terms = { amount: money(amount), everyMonths: every }
        edited = withComing(edited, payments, due, terms, how, today)
      }
      return setAside(plan([edited], payments), today).monthly.amount / 1000
    })
  }
  const times = (count: number, amount: number) => Array.from({ length: count }, () => amount)

  it('a yearly bill saved as monthly by mistake asks all of it once corrected', () => {
    const monthly = { ...yearly, firstDue: '2027-07-10', everyMonths: 1 }
    const fix = { month: 2, due: '2027-07-10' }
    expect(asked(monthly, 7, [fix])).toEqual([0, ...times(5, 720)])
    // Fixing a mistake counts January as if it had asked too.
    expect(asked(monthly, 7, [{ ...fix, how: 'fix' }])).toEqual([0, ...times(5, 600)])
    expect(asked(monthly, 7, [{ ...fix, month: 1 }])).toEqual(times(6, 600))
  })

  it('moved earlier, the months left ask the rest', () => {
    const asks = asked(yearly, 7, [{ month: 4, due: '2027-07-10' }])
    expect(asks).toEqual([...times(3, 400), ...times(3, 800)])
  })

  it('moved later, what the months over asked still counts', () => {
    const july = { ...yearly, firstDue: '2027-07-10' }
    const asks = asked(july, 10, [{ month: 4, due: '2027-10-10' }])
    expect(asks).toEqual([...times(3, 600), ...times(6, 300)])
  })

  it('moved twice, each month keeps what it asked', () => {
    const asks = asked(yearly, 9, [
      { month: 3, due: '2027-07-10' },
      { month: 5, due: '2027-09-10' },
    ])
    // 800 by February, 700 a month until May, and the last 1.400 over 4 months.
    expect(asks).toEqual([400, 400, 700, 700, ...times(4, 350)])
  })

  it('coming twice as often for the same price, no month asks for it twice', () => {
    const asks = asked(yearly, 10, [{ month: 4, due: '2027-10-10', every: 6 }])
    expect(asks).toEqual(times(9, 400))
  })

  it('moved after it was paid late, saving goes on from that payment', () => {
    const tax = { ...yearly, firstDue: '2027-01-10' }
    const late = paid(tax, '2027-01-10', { date: '2027-02-20' })
    const asks = asked(tax, 12, [{ month: 6, due: '2027-12-10' }], [late])
    // January asked for the next one too, as if it had been paid on time.
    expect(asks).toEqual([...times(5, 300), ...times(6, 350)])
  })

  it('moved as late as one that already costs more, the months over keep the price they asked', () => {
    // Paid ahead in January, a dearer price set for 2028, and then that payment was deleted.
    const ahead = paid(yearly, '2027-10-10', { date: '2027-01-20' })
    const dearer = { amount: money(4_800_000), everyMonths: 12 }
    const raised = withComing(yearly, [ahead], '2028-10-10', dearer, 'new', '2027-02-15')
    const moved = withComing(raised, [], '2028-10-10', dearer, 'new', '2027-05-15')
    const saving = (today: string) => setAside(plan([moved]), today).dues[0]?.saving
    // January to April asked 400.000 each. Saving goes on a year before it is due, with 3.200.000 left.
    expect(saving('2027-05-15')?.shouldHave).toEqual(money(1_600_000))
    expect(saving('2027-10-15')?.monthly).toEqual(money(266_667))
  })

  it('starting again after it had ended, the months it was ended asked nothing', () => {
    const monthly = { amount: money(100_000), everyMonths: 1 }
    const ended = bill('gym', {
      ...monthly,
      startDate: '2026-01-02',
      firstDue: '2026-12-10',
      endDate: '2026-12-31',
    })
    const last = paid(ended, '2026-12-10', { date: '2026-12-10' })
    const again = (next: string, terms = monthly) => ({
      ...withComing(ended, [last], next, terms, 'new', '2028-06-02', true),
      endDate: null,
    })
    const asks = (one: Recurring, today: string) => setAside(plan([one], [last]), today).monthly
    expect(asks(again('2028-08-10'), '2028-07-02')).toEqual(money(100_000))
    const yearlyNow = { amount: money(1_200_000), everyMonths: 12 }
    expect(asks(again('2028-12-10', yearlyNow), '2028-06-02')).toEqual(money(200_000))
    expect(asks(again('2029-07-10', yearlyNow), '2028-07-02')).toEqual(money(100_000))
  })

  it('moved after paying, the one paid is due again when that payment is deleted', () => {
    const july = { ...yearly, firstDue: '2027-07-10' }
    const early = paid(july, '2027-07-10', { date: '2027-07-05' })
    const terms = termsAt(july, [], july.firstDue)
    for (const next of ['2028-04-10', '2028-09-10']) {
      const moved = withComing(july, [early], next, terms, 'new', '2027-07-05')
      const dues = (payments: Payment[]) =>
        setAside(plan([moved], payments), '2027-08-05').dues.map(({ due }) => due)
      expect(dues([early])).toEqual([next])
      expect(dues([{ ...early, ...deleted }])).toEqual(['2027-07-10', next])
    }
  })

  it('ended for a while, only the months before asked, also when it is taken back at once', () => {
    const terms = { amount: money(1_200_000), everyMonths: 12 }
    const one = bill('club', { ...terms, startDate: '2027-10-10', firstDue: '2028-10-10' })
    const end = (day: string) => withEnd(one, [], '2028-06-30', day)
    const again = (ended: Recurring, today: string) =>
      setAside(
        plan([
          withEnd(withComing(ended, [], one.firstDue, terms, 'new', today, true), [], null, today),
        ]),
        today,
      ).dues[0]?.saving.monthly
    // October to December asked 100.000 each, and 900.000 is left over June to September.
    expect(again(end('2028-01-05'), '2028-06-05')).toEqual(money(225_000))
    expect(again(end('2028-06-05'), '2028-06-05')).toEqual(money(100_000))
  })

  it('moved there and back, a price set by a payment stays the one that was asked', () => {
    const one = bill('tax', {
      startDate: '2026-01-02',
      firstDue: '2026-10-10',
      amount: money(3_600_000),
    })
    const dearer = paid(one, '2026-10-10', {
      date: '2026-10-10',
      amount: money(4_800_000),
      setsPrice: true,
    })
    const terms = termsAt(one, [dearer], '2027-10-10')
    const march = withComing(one, [dearer], '2027-07-10', terms, 'new', '2027-03-15')
    const may = withComing(march, [dearer], '2027-09-10', terms, 'new', '2027-05-15')
    const ask = (edited: Recurring, today: string) =>
      setAside(plan([edited], [dearer]), today).monthly
    // 400.000 for 5 months, 700.000 for 2, and 1.400.000 is left over May to August.
    expect(ask(march, '2027-04-15')).toEqual(money(700_000))
    expect(ask(may, '2027-08-15')).toEqual(money(350_000))
  })

  it('moved after paying, a new price once that payment is deleted keeps the date it moved to', () => {
    const july = { ...yearly, firstDue: '2027-07-10' }
    const early = paid(july, '2027-07-10', { date: '2027-07-05' })
    const terms = termsAt(july, [], july.firstDue)
    const moved = withComing(july, [early], '2028-04-10', terms, 'new', '2027-07-05')
    const dearer = { ...terms, amount: money(3_700_000) }
    const raised = withComing(moved, [], '2027-07-10', dearer, 'new', '2027-07-05')
    const { dues } = setAside(plan([raised]), '2027-07-11')
    expect(dues.map(({ due, price }) => [due, price.amount])).toEqual([
      ['2027-07-10', 3_700_000],
      ['2028-04-10', 3_700_000],
    ])
  })
})
