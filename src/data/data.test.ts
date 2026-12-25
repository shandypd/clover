import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { money, type Money } from '../domain/money.ts'
import { missedOf, missedWithout } from '../domain/missed.ts'
import type { Payment, Recurring } from '../domain/records.ts'
import { nextDue, setAside, termsAt, withComing, withNext } from '../domain/recurring.ts'
import { topUpOf } from '../domain/topUps.ts'
import { bill, carTax, carTaxPaid, records } from '../testData.ts'
import { exportBackup, importBackup, type AppKind } from './backup.ts'
import { CloverDatabase, readRecords } from './db.ts'
import { encryptText } from './encryption.ts'
import {
  addPaidBill,
  deletePayment,
  deleteRecurring,
  savePayment,
  saveRecurring,
  saveSettings,
} from './repository.ts'

const PASSWORD = 'correct horse battery'
let laptop: CloverDatabase
let phone: CloverDatabase

/** Dates in messages leave out this year, so the clock stands still in 2026. */
const BASELINE = new Date('2026-12-18T12:00:00')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: BASELINE })
  laptop = new CloverDatabase(`laptop-${crypto.randomUUID()}`)
  phone = new CloverDatabase(`phone-${crypto.randomUUID()}`)
})

afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  await Promise.all([laptop.delete(), phone.delete()])
})

const copy = async (from: CloverDatabase, to: CloverDatabase) =>
  importBackup(to, (await exportBackup(from, PASSWORD, 'real')).file, PASSWORD, 'real')

/** Makes a change as if at that moment, such as 2026-03-05T09:00, or at noon on a day. */
const on = async <T>(moment: string, change: () => Promise<T>): Promise<T> => {
  const now = new Date(moment.includes('T') ? moment : `${moment}T12:00:00`)
  vi.setSystemTime(now)
  try {
    return await change()
  } finally {
    vi.setSystemTime(BASELINE)
  }
}

const contentsOf = async (db: CloverDatabase) => ({
  version: 1,
  exportedAt: 1,
  ...(await readRecords(db)),
})

describe('saving', () => {
  it('stores nothing when the entry is invalid', async () => {
    await expect(saveRecurring(laptop, null, { ...carTax, name: '' })).rejects.toThrow()
    expect(await laptop.recurring.count()).toBe(0)
  })

  it('leaves an untouched bill alone', async () => {
    const id = await saveRecurring(laptop, null, carTax)
    const before = await laptop.recurring.get(id)
    await saveRecurring(laptop, id, carTax)
    expect(await laptop.recurring.get(id)).toEqual(before)
  })

  it('refuses a form that was opened before a newer change', async () => {
    const id = await saveRecurring(laptop, null, carTax)
    const seen = (await laptop.recurring.get(id))?.updatedAt
    await saveRecurring(laptop, id, { ...carTax, name: 'First' }, seen)
    await expect(saveRecurring(laptop, id, { ...carTax, name: 'Second' }, seen)).rejects.toThrow(
      'changed',
    )
    expect((await laptop.recurring.get(id))?.name).toBe('First')
  })

  it('does not bring a deleted entry back', async () => {
    const id = await saveRecurring(laptop, null, carTax)
    await deleteRecurring(laptop, id)
    await expect(saveRecurring(laptop, id, carTax)).rejects.toThrow('deleted')
  })

  it('keeps when a record was added through an edit and a deletion', async () => {
    const added = new Date('2026-03-05T08:00').getTime()
    const id = await on('2026-03-05T08:00', () => saveRecurring(laptop, null, carTax))
    const paid = await on('2026-03-05T08:00', () =>
      savePayment(laptop, null, { ...carTaxPaid(id), date: '2026-03-05' }),
    )
    await on('2026-03-06', () => saveRecurring(laptop, id, { ...carTax, name: 'Renamed' }))
    await on('2026-03-06', () => deletePayment(laptop, paid))
    await on('2026-03-06', () => deleteRecurring(laptop, id))
    const { recurring, payments } = await readRecords(laptop)
    for (const record of [...recurring, ...payments]) {
      expect(record.createdAt).toBe(added)
      expect(record.updatedAt).toBeGreaterThan(added)
    }
  })
})

describe('paying a bill', () => {
  const due = carTax.firstDue
  const setUp = async () => {
    const id = await saveRecurring(laptop, null, carTax)
    const payment = (on: string) => ({ ...carTaxPaid(id), due: on })
    return { id, payment }
  }

  it('pays only the next one due, and once', async () => {
    const { payment } = await setUp()
    await expect(savePayment(laptop, null, payment('2028-05-15'))).rejects.toThrow('changed')
    await savePayment(laptop, null, payment(due))
    await expect(savePayment(laptop, null, payment(due))).rejects.toThrow('changed')
    expect(await laptop.payments.count()).toBe(1)
  })

  it('refuses a day after today, but still corrects one that slipped in', async () => {
    const { payment } = await setUp()
    const tomorrow = { ...payment(due), date: '2026-12-19' }
    await expect(savePayment(laptop, null, tomorrow)).rejects.toThrow('cannot be in the future')
    expect(await laptop.payments.count()).toBe(0)
    const fields = { id: 'imported', ownerId: 'self', createdAt: 1, updatedAt: 1, deletedAt: null }
    await laptop.payments.put({ ...tomorrow, ...fields })
    await savePayment(laptop, 'imported', { ...tomorrow, note: 'Corrected' })
    expect((await laptop.payments.get('imported'))?.note).toBe('Corrected')
  })

  it('makes the bill due again when the payment is deleted', async () => {
    const { id, payment } = await setUp()
    const paid = await savePayment(laptop, null, payment(due))
    const next = async () => {
      const { recurring, payments } = await readRecords(laptop)
      return nextDue(recurring.find((one) => one.id === id) as Recurring, payments)
    }
    expect(await next()).toBe('2028-05-15')
    await deletePayment(laptop, paid)
    expect(await next()).toBe(due)
  })

  describe('the price a payment sets for the ones after it', () => {
    const price = money(6_600_000)
    const mistake = money(66_000_000)
    /** A bill whose first payment had a zero too many, and set the price. */
    const misPaid = async () => {
      const { id, payment } = await setUp()
      const draft = (amount: Money) => ({ ...payment(due), amount, setsPrice: true })
      const paid = await savePayment(laptop, null, draft(mistake))
      const nextPrice = async (device = laptop) => {
        const records = await readRecords(device)
        const bill = records.recurring.find((one) => one.id === id)
        return bill && termsAt(bill, records.payments, nextDue(bill, records.payments)).amount
      }
      const newPrice = async (amount: Money, how: 'new' | 'fix' = 'new') => {
        const { recurring, payments } = await readRecords(laptop)
        const bill = recurring.find((one) => one.id === id) as Recurring
        const next = nextDue(bill, payments)
        const terms = { amount, everyMonths: 12 }
        await saveRecurring(
          laptop,
          id,
          withNext(bill, payments, next, next, terms, how, '2026-12-18'),
        )
      }
      return { id, paid, draft, nextPrice, newPrice }
    }

    it('is corrected with the payment, and goes when it is deleted', async () => {
      const { paid, draft, nextPrice } = await misPaid()
      expect(await nextPrice()).toEqual(mistake)
      await savePayment(laptop, paid, draft(price))
      expect(await nextPrice()).toEqual(price)
      await deletePayment(laptop, paid)
      expect(await nextPrice()).toEqual(carTax.amount)
    })

    it('stays as it was changed on purpose since', async () => {
      for (const how of ['new', 'fix'] as const) {
        const { paid, draft, nextPrice, newPrice } = await misPaid()
        await on('2026-12-18T13:00', () => newPrice(money(7_000_000), how))
        await savePayment(laptop, paid, draft(price))
        expect(await nextPrice(), how).toEqual(money(7_000_000))
        await deletePayment(laptop, paid)
        await on('2026-12-18T14:00', () => savePayment(laptop, null, draft(price)))
        // Paid again after that change, it sets the price again.
        expect(await nextPrice(), how).toEqual(price)
      }
    })

    it('is right after an import, also when the bill was edited elsewhere meanwhile', async () => {
      const { id, paid, draft, nextPrice } = await misPaid()
      await copy(laptop, phone)
      expect(await nextPrice(phone)).toEqual(mistake)
      await savePayment(laptop, paid, draft(price))
      await saveRecurring(phone, id, { ...carTax, name: 'Renamed' })
      await copy(laptop, phone)
      expect(await nextPrice(phone)).toEqual(price)
      expect((await phone.recurring.get(id))?.name).toBe('Renamed')
    })
  })

  it('does not move the next due date back to one already paid', async () => {
    const { id, payment } = await setUp()
    await savePayment(laptop, null, payment(due))
    const back = { ...carTax, firstDue: due.replace('05', '04') }
    await expect(saveRecurring(laptop, id, back)).rejects.toThrow('already paid')
    await saveRecurring(laptop, id, { ...carTax, firstDue: '2028-03-01' })
  })

  it('refuses that too once the next due date was moved and moved back', async () => {
    const monthly = { ...carTax, firstDue: '2026-12-05', everyMonths: 1 }
    const id = await saveRecurring(laptop, null, monthly)
    await savePayment(laptop, null, { ...carTaxPaid(id), due: '2026-12-05', months: 1 })
    for (const firstDue of ['2027-01-10', '2027-01-05']) {
      await saveRecurring(laptop, id, { ...monthly, firstDue })
    }
    await expect(saveRecurring(laptop, id, { ...monthly, firstDue: '2026-12-03' })).rejects.toThrow(
      'Next due must be after 5 Dec, which is already paid',
    )
    expect((await readRecords(laptop)).payments).toMatchObject([{ due: '2026-12-05' }])
  })

  it('refuses a correction that would cover a due date paid since', async () => {
    const internet = { ...carTax, name: 'Internet', firstDue: '2026-10-05', everyMonths: 1 }
    const id = await saveRecurring(laptop, null, { ...internet, amount: money(300_000) })
    const month = (on: string) => ({
      ...carTaxPaid(id),
      date: on,
      due: on,
      months: 1,
      amount: money(300_000),
    })
    const october = await savePayment(laptop, null, month('2026-10-05'))
    await savePayment(laptop, null, month('2026-11-05'))
    const longer = { ...month('2026-10-05'), months: 3, amount: money(900_000) }
    await expect(savePayment(laptop, october, longer)).rejects.toThrow(
      '5 Nov is paid already. Choose 1 month or fewer.',
    )
    expect((await laptop.payments.get(october))?.months).toBe(1)
    await savePayment(laptop, october, { ...month('2026-10-05'), amount: money(310_000) })
    expect((await laptop.payments.get(october))?.amount).toEqual(money(310_000))
  })

  it('corrects a payment from before the next due date was moved', async () => {
    const internet = { ...carTax, name: 'Internet', firstDue: '2026-12-05', everyMonths: 1 }
    const id = await saveRecurring(laptop, null, { ...internet, amount: money(300_000) })
    const month = (due: string) => ({
      ...carTaxPaid(id),
      date: '2026-12-05',
      due,
      months: 1,
      amount: money(300_000),
    })
    const early = await savePayment(laptop, null, month('2026-12-05'))
    await saveRecurring(laptop, id, { ...internet, amount: money(300_000), firstDue: '2026-12-20' })
    await savePayment(laptop, null, month('2026-12-20'))
    await savePayment(laptop, early, { ...month('2026-12-05'), amount: money(310_000) })
    expect((await laptop.payments.get(early))?.amount).toEqual(money(310_000))
  })

  it('corrects the amount of an imported payment that already covers a later one', async () => {
    const internet = { ...carTax, name: 'Internet', firstDue: '2026-10-05', everyMonths: 1 }
    const id = await saveRecurring(laptop, null, { ...internet, amount: money(300_000) })
    const fields = { ownerId: 'self', createdAt: 1, updatedAt: 1, deletedAt: null }
    const month = (due: string, months: number) => ({
      ...carTaxPaid(id),
      date: due,
      due,
      months,
      amount: money(300_000 * months),
    })
    await laptop.payments.bulkPut([
      { ...month('2026-10-05', 3), ...fields, id: 'october' },
      { ...month('2026-11-05', 1), ...fields, id: 'november' },
    ])
    await savePayment(laptop, 'october', { ...month('2026-10-05', 3), amount: money(890_000) })
    expect((await laptop.payments.get('october'))?.amount).toEqual(money(890_000))
    // Reaching further still refuses.
    await expect(savePayment(laptop, 'october', month('2026-10-05', 4))).rejects.toThrow(
      '5 Nov is paid already',
    )
  })

  it('keeps and corrects payments after the bill was deleted', async () => {
    const { id, payment } = await setUp()
    const paid = await savePayment(laptop, null, payment(due))
    await deleteRecurring(laptop, id)
    await savePayment(laptop, paid, { ...payment(due), amount: money(5_900_000) })
    expect((await laptop.payments.get(paid))?.amount).toEqual(money(5_900_000))
  })
})

describe('paying what was missed bit by bit', () => {
  const internet = {
    ...carTax,
    name: 'Internet',
    firstDue: '2026-09-20',
    amount: money(300_000),
    everyMonths: 1,
  }
  const missedOn = async (device: CloverDatabase) =>
    missedOf(setAside(await readRecords(device), '2026-12-18').dues)[0]
  /** What a form opened now would save. */
  const draftOf = async (device: CloverDatabase, amount: number) => {
    const missed = await missedOn(device)
    if (!missed) throw new Error('Nothing is missed')
    const paid = { date: '2026-12-18', amount: money(amount) }
    const bill = { billId: missed.bill.id, note: 'Internet' }
    return { ...bill, ...paid, ...topUpOf(missed) }
  }
  const pay = async (device: CloverDatabase, amount: number) =>
    savePayment(device, null, await draftOf(device, amount))
  const leftOn = async (device: CloverDatabase) => (await missedOn(device))?.owed.amount ?? 0

  it('counts, corrects and deletes each payment', async () => {
    await saveRecurring(laptop, null, internet)
    const first = await pay(laptop, 100_000)
    const second = await pay(laptop, 300_000)
    expect(await leftOn(laptop)).toBe(500_000)
    const stored = (await laptop.payments.get(first)) as Payment
    const without = missedWithout(await readRecords(laptop), stored, '2026-12-18')
    if (!without) throw new Error('Nothing to correct it against')
    const amount = money(150_000)
    const towards = topUpOf(without.missed)
    const { billId, note, date } = stored
    await savePayment(laptop, first, { billId, note, date, amount, ...towards })
    expect(await leftOn(laptop)).toBe(450_000)
    await deletePayment(laptop, second)
    expect(await leftOn(laptop)).toBe(750_000)
  })

  it('refuses one from a form opened before something else cleared a month', async () => {
    await saveRecurring(laptop, null, internet)
    const old = await draftOf(laptop, 900_000)
    await pay(laptop, 300_000)
    await expect(savePayment(laptop, null, old)).rejects.toThrow('changed elsewhere')
    // Also when it cleared none, but left less.
    const older = await draftOf(laptop, 600_000)
    await pay(laptop, 100_000)
    await expect(savePayment(laptop, null, older)).rejects.toThrow('changed elsewhere')
  })

  it('refuses to cover a month that a payment made since paid, all or in part', async () => {
    const id = await saveRecurring(laptop, null, internet)
    const september = { ...carTaxPaid(id), date: '2026-09-20', due: '2026-09-20', months: 1 }
    const paid = await savePayment(laptop, null, september)
    const longer = () => savePayment(laptop, paid, { ...september, months: 2 })
    await pay(laptop, 100_000)
    await expect(longer()).rejects.toThrow('is paid in part already. Choose 1 month')
    await pay(laptop, 200_000)
    await expect(longer()).rejects.toThrow('is paid already. Choose 1 month')
    expect(await leftOn(laptop)).toBe(300_000)
  })

  it('refuses to cover what is coming once that was edited apart', async () => {
    const id = await saveRecurring(laptop, null, internet)
    const september = { ...carTaxPaid(id), date: '2026-09-20', due: '2026-09-20', months: 1 }
    const paid = await savePayment(laptop, null, september)
    const { recurring, payments } = await readRecords(laptop)
    const terms = { amount: money(350_000), everyMonths: 1 }
    const bill = recurring[0] as Recurring
    const dearer = withComing(bill, payments, '2026-12-20', terms, 'new', '2026-12-18')
    await saveRecurring(laptop, id, dearer)
    await expect(savePayment(laptop, paid, { ...september, months: 6 })).rejects.toThrow(
      'Choose 3 months or fewer',
    )
    await savePayment(laptop, paid, { ...september, months: 3 })
    expect(await leftOn(laptop)).toBe(0)
  })

  it('refuses nothing paid, unless nothing is owed', async () => {
    await saveRecurring(laptop, null, internet)
    await expect(pay(laptop, 0)).rejects.toThrow('Enter an amount above 0')
    const draft = await draftOf(laptop, 0)
    await savePayment(laptop, null, { ...draft, waived: money(900_000) })
    expect(await leftOn(laptop)).toBe(0)
  })

  it('refuses to cover a month already paid, also once what is coming moved', async () => {
    const id = await saveRecurring(laptop, null, internet)
    const month = (due: string, months = 1) => ({ ...carTaxPaid(id), date: due, due, months })
    const september = await savePayment(laptop, null, month('2026-09-20'))
    await savePayment(laptop, null, month('2026-10-20'))
    const { recurring, payments } = await readRecords(laptop)
    const terms = { amount: money(300_000), everyMonths: 1 }
    const bill = recurring[0] as Recurring
    const moved = withComing(bill, payments, '2027-01-05', terms, 'new', '2026-12-18')
    await saveRecurring(laptop, id, moved)
    await expect(savePayment(laptop, september, month('2026-09-20', 3))).rejects.toThrow(
      'is paid already',
    )
    expect(await leftOn(laptop)).toBe(300_000)
  })

  it('adds up what two devices paid, also when one moved what is coming', async () => {
    const id = await saveRecurring(laptop, null, internet)
    await pay(laptop, 100_000)
    await copy(laptop, phone)
    await pay(laptop, 200_000)
    await pay(phone, 300_000)
    const { recurring, payments } = await readRecords(phone)
    const bill = recurring[0] as Recurring
    const terms = { amount: money(300_000), everyMonths: 1 }
    const moved = withComing(bill, payments, '2027-01-05', terms, 'new', '2026-12-18')
    await saveRecurring(phone, id, moved)
    expect((await copy(laptop, phone)).toCheck).toEqual([])
    expect((await copy(phone, laptop)).toCheck).toEqual([])
    expect(await leftOn(laptop)).toBe(300_000)
    expect(await readRecords(laptop)).toEqual(await readRecords(phone))
  })

  it('lists it when both devices paid all of it', async () => {
    await saveRecurring(laptop, null, internet)
    await copy(laptop, phone)
    await pay(laptop, 900_000)
    await pay(phone, 900_000)
    expect((await copy(phone, laptop)).toCheck).toEqual([
      'Internet: 900.000 more paid than was missed',
    ])
    expect(await leftOn(laptop)).toBe(0)
  })

  it('keeps the last payment of a new bill when what is coming moves', async () => {
    const id = await on('2026-08-25', () => addPaidBill(laptop, internet, '2026-08-20'))
    const { recurring, payments } = await readRecords(laptop)
    const terms = { amount: money(300_000), everyMonths: 1 }
    const bill = recurring[0] as Recurring
    const moved = withComing(bill, payments, '2027-01-05', terms, 'new', '2026-12-18')
    await saveRecurring(laptop, id, moved)
    expect((await readRecords(laptop)).payments).toMatchObject([{ due: '2026-08-20' }])
    expect(await leftOn(laptop)).toBe(900_000)
  })
})

it('a payment made again after the next due date moved to within its months can be saved', async () => {
  const yearly = { ...carTax, firstDue: '2026-12-10', amount: money(3_600_000) }
  const id = await on('2026-12-05', () => saveRecurring(laptop, null, yearly))
  const pay = { ...carTaxPaid(id), date: '2026-12-05', due: '2026-12-10', months: 12 }
  const first = await on('2026-12-05', () => savePayment(laptop, null, pay))
  const all = await readRecords(laptop)
  const terms = { amount: yearly.amount, everyMonths: 12 }
  const bill = all.recurring[0] as Recurring
  const moved = withComing(bill, all.payments, '2027-09-10', terms, 'new', '2026-12-05')
  await saveRecurring(laptop, id, moved)
  await deletePayment(laptop, first)
  await on('2026-12-05', () => savePayment(laptop, null, pay))
  const { dues } = setAside(await readRecords(laptop), '2026-12-05')
  expect(dues.map(({ due }) => due)).toEqual(['2027-09-10'])
})

describe('adding a bill paid before', () => {
  const carTax2027 = { ...carTax, firstDue: '2027-03-10', amount: money(2_400_000) }

  it('saves its last payment, for the due date one period before the next', async () => {
    const id = await addPaidBill(laptop, carTax2027, '2026-03-10')
    const all = await readRecords(laptop)
    expect(all.payments).toMatchObject([
      { billId: id, date: '2026-03-10', due: '2026-03-10', months: 12, amount: money(2_400_000) },
    ])
    const saved = all.recurring.find((one) => one.id === id) as Recurring
    expect(nextDue(saved, all.payments)).toBe('2027-03-10')
    // Saved from March to February, 200.000 a month, so 10 months by December.
    const plan = setAside(all, '2026-12-21')
    expect([plan.monthly.amount, plan.shouldHave.amount]).toEqual([200_000, 2_000_000])
    expect(plan.dues.some(({ overdue }) => overdue)).toBe(false)
  })

  it('moves its last payment along when the next due date is corrected', async () => {
    const yearly = { ...carTax, firstDue: '2027-12-01', amount: money(1_200_000) }
    const id = await on('2026-11-20', () => addPaidBill(laptop, yearly, '2025-11-28'))
    await on('2026-11-20', () => saveRecurring(laptop, id, { ...yearly, firstDue: '2026-11-30' }))
    const all = await readRecords(laptop)
    expect(all.payments).toMatchObject([{ date: '2025-11-28', due: '2025-11-30', months: 12 }])
    const plan = setAside(all, '2026-11-20')
    expect(plan.dues.map(({ due }) => due)).toEqual(['2026-11-30', '2027-11-30'])
    expect(plan.dues[0]).toMatchObject({ overdue: false, saving: { from: '2025-11-01' } })
  })

  it('moves its last payment along both ways, until another is paid', async () => {
    const id = await addPaidBill(laptop, carTax2027, '2026-03-10')
    const dues = async (firstDue: string) => {
      await saveRecurring(laptop, id, { ...carTax2027, firstDue })
      return (await readRecords(laptop)).payments.map(({ due }) => due).sort()
    }
    expect(await dues('2026-03-10')).toEqual(['2025-03-10'])
    expect(await dues('2027-08-20')).toEqual(['2026-08-20'])
    expect(await dues('2027-03-10')).toEqual(['2026-03-10'])
    await savePayment(laptop, null, { ...carTaxPaid(id), due: '2027-03-10' })
    expect(await dues('2028-04-10')).toEqual(['2026-03-10', '2027-03-10'])
  })

  it('refuses a last payment after today, or not before the next due date', async () => {
    await expect(addPaidBill(laptop, carTax2027, '2026-12-19')).rejects.toThrow(
      'Last paid cannot be in the future',
    )
    const soon = { ...carTax2027, firstDue: '2026-12-10' }
    await expect(addPaidBill(laptop, soon, '2026-12-10')).rejects.toThrow(
      'Last paid must be before 10 Dec',
    )
    expect(await laptop.recurring.count()).toBe(0)
    expect(await laptop.payments.count()).toBe(0)
  })
})

describe('the default buffer', () => {
  const stored = async (db: CloverDatabase) => (await readRecords(db)).settings
  const change = async (db: CloverDatabase, buffer: number) =>
    saveSettings(db, { buffer }, (await stored(db))[0]?.updatedAt)

  it('is one record, however often it changes', async () => {
    await change(laptop, 10)
    await change(laptop, 20)
    expect(await stored(laptop)).toMatchObject([{ id: 'settings', buffer: 20 }])
  })

  it.each([-1, 2.5, 101])('refuses %d percent, also for one bill', async (buffer) => {
    await expect(change(laptop, buffer)).rejects.toThrow('whole number from 0 to 100')
    await expect(saveRecurring(laptop, null, { ...carTax, buffer })).rejects.toThrow('0 to 100')
    expect(await stored(laptop)).toEqual([])
  })

  it('is not overwritten from a form filled before another change', async () => {
    await change(laptop, 10)
    await expect(saveSettings(laptop, { buffer: 20 }, undefined)).rejects.toThrow(
      'changed elsewhere',
    )
    expect(await stored(laptop)).toMatchObject([{ buffer: 10 }])
  })

  it('set on two devices, the newest wins on both', async () => {
    await on('2026-12-16', () => change(laptop, 10))
    await on('2026-12-17', () => change(phone, 20))
    // Saved again without a change, it is no newer.
    await change(laptop, 10)
    await copy(laptop, phone)
    await copy(phone, laptop)
    expect(await stored(laptop)).toMatchObject([{ buffer: 20 }])
    expect(await stored(phone)).toEqual(await stored(laptop))
  })
})

describe('backup', () => {
  it('restores everything on an empty device, exactly', async () => {
    const id = await saveRecurring(laptop, null, carTax)
    await savePayment(laptop, null, carTaxPaid(id))
    const gone = await saveRecurring(laptop, null, { ...carTax, name: 'Gone' })
    await deleteRecurring(laptop, gone)
    await saveSettings(laptop, { buffer: 10 }, undefined)
    for (const table of laptop.recordTables) expect(await table.count()).toBeGreaterThan(0)
    expect(await copy(laptop, phone)).toEqual({
      added: 4,
      updated: 0,
      unchanged: 0,
      stillDeleted: 0,
      toCheck: [],
    })
    expect(await readRecords(phone)).toEqual(await readRecords(laptop))
  })

  it('changes nothing when imported twice', async () => {
    await saveRecurring(laptop, null, carTax)
    await copy(laptop, phone)
    expect(await copy(laptop, phone)).toEqual({
      added: 0,
      updated: 0,
      unchanged: 1,
      stillDeleted: 0,
      toCheck: [],
    })
  })

  it('brings two devices to the same state, including deletions', async () => {
    const shared = await saveRecurring(laptop, null, carTax)
    const gone = await saveRecurring(laptop, null, { ...carTax, name: 'Gone' })
    const paid = await savePayment(laptop, null, carTaxPaid(shared))
    await copy(laptop, phone)
    await saveRecurring(phone, shared, { ...carTax, name: 'Renamed' })
    await savePayment(phone, paid, { ...carTaxPaid(shared), amount: money(5_900_000) })
    await deleteRecurring(laptop, gone)
    await saveRecurring(laptop, null, { ...carTax, name: 'New' })

    await copy(laptop, phone)
    await copy(phone, laptop)
    expect(await readRecords(phone)).toEqual(await readRecords(laptop))
    expect((await laptop.recurring.get(shared))?.name).toBe('Renamed')
    expect((await laptop.payments.get(paid))?.amount).toEqual(money(5_900_000))
    expect((await laptop.recurring.get(gone))?.deletedAt).not.toBeNull()
  })

  it('keeps a payment deleted on one device after the other edited it', async () => {
    const id = await saveRecurring(laptop, null, carTax)
    const paid = await savePayment(laptop, null, carTaxPaid(id))
    await copy(laptop, phone)
    await on('2026-12-18T13:00', () =>
      savePayment(laptop, paid, { ...carTaxPaid(id), amount: money(5_900_000) }),
    )
    await on('2026-12-18T14:00', () => deletePayment(phone, paid))
    await copy(phone, laptop)
    await copy(laptop, phone)
    expect((await laptop.payments.get(paid))?.deletedAt).not.toBeNull()
    expect(await readRecords(phone)).toEqual(await readRecords(laptop))
  })

  it('keeps a deletion when the other device only entered a value later', async () => {
    const id = await saveRecurring(laptop, null, carTax)
    await copy(laptop, phone)
    await deleteRecurring(phone, id)
    // Later than the deletion by the clock, yet nothing was changed.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1_000)
    await saveRecurring(laptop, id, carTax)
    await copy(phone, laptop)
    expect((await laptop.recurring.get(id))?.deletedAt).not.toBeNull()
  })

  it('hides the data and refuses a wrong password', async () => {
    await saveRecurring(laptop, null, carTax)
    const { file } = await exportBackup(laptop, PASSWORD, 'real')
    expect(file).not.toContain('Example')
    await expect(importBackup(phone, file, 'wrong', 'real')).rejects.toThrow('Wrong password')
    expect(await phone.recurring.count()).toBe(0)
  })

  it.each([
    ['another file', 'hello', 'not a Clover backup'],
    ['a damaged file', '{"format":"clover-backup"}', 'This backup file is damaged'],
    [
      'a file cut short',
      '{"format":"clover-backup","version":1,"sa',
      'This backup file is damaged',
    ],
    ['a newer file', '{"format":"clover-backup","version":2,"new":1}', 'Update the app first'],
  ])('explains %s', async (_name, file, message) => {
    await expect(importBackup(phone, file, PASSWORD, 'real')).rejects.toThrow(message)
  })

  it('opens a file the way it says it was encrypted, within limits', async () => {
    await saveRecurring(laptop, null, carTax)
    const { file } = await exportBackup(laptop, PASSWORD, 'real')
    const outer = JSON.parse(file) as Record<string, unknown>
    expect(outer).toMatchObject({
      version: 1,
      key: 'PBKDF2-SHA-256',
      iterations: 600_000,
      cipher: 'AES-256-GCM',
    })
    const derive = vi.spyOn(crypto.subtle, 'deriveKey')
    const change = (some: object) =>
      importBackup(phone, JSON.stringify({ ...outer, ...some }), PASSWORD, 'real')
    for (const some of [
      { iterations: 99_999 },
      { iterations: 10_000_001 },
      { iterations: 600_000.5 },
      { cipher: 'none' },
      { salt: '' },
    ]) {
      await expect(change(some)).rejects.toThrow('This backup file is damaged')
    }
    expect(derive).not.toHaveBeenCalled()
    // Another number of rounds makes another key.
    await expect(change({ iterations: 100_000 })).rejects.toThrow('Wrong password')
    expect(derive.mock.calls[0]?.[0]).toMatchObject({ iterations: 100_000 })
    expect(await phone.recurring.count()).toBe(0)
    const fewer = await encryptText(JSON.stringify(await contentsOf(laptop)), PASSWORD, 100_000)
    expect((await importBackup(phone, fewer, PASSWORD, 'real')).added).toBe(1)
  })

  it('says it cannot tell a wrong password from damage', async () => {
    await saveRecurring(laptop, null, carTax)
    const { file } = await exportBackup(laptop, PASSWORD, 'real')
    const outer = JSON.parse(file) as { data: string }
    const data = `${outer.data.startsWith('A') ? 'B' : 'A'}${outer.data.slice(1)}`
    const damaged = JSON.stringify({ ...outer, data })
    for (const [text, password] of [
      [damaged, PASSWORD],
      [file, 'wrong'],
    ] as const) {
      const attempt = importBackup(phone, text, password, 'real')
      await expect(attempt).rejects.toThrow('Wrong password, or the file is damaged.')
    }
    expect(await phone.recurring.count()).toBe(0)
  })

  it.each([
    ['an unknown field', { category: 'bills' }],
    ['an amount too large to add up', { amount: money(Number.MAX_SAFE_INTEGER) }],
  ])('imports nothing when one record has %s', async (_name, change) => {
    const good = bill('a')
    const send = async (bad: object) => {
      const contents = { version: 1, exportedAt: 1, ...records({ recurring: [good] }) }
      const recurring = [good, { ...good, id: 'b', ...bad }]
      return importBackup(
        phone,
        await encryptText(JSON.stringify({ ...contents, recurring }), PASSWORD),
        PASSWORD,
        'real',
      )
    }
    await expect(send(change)).rejects.toThrow('cannot read')
    expect(await phone.recurring.count()).toBe(0)
    // Only that change is wrong with the file.
    expect((await send({})).added).toBe(2)
  })

  it('refuses a file with a record twice, or without records', async () => {
    const contents = { version: 1, exportedAt: 1, ...records({ recurring: [bill('a')] }) }
    const twice = { ...contents, recurring: [...contents.recurring, ...contents.recurring] }
    for (const text of [JSON.stringify(twice), 'not a record']) {
      const file = await encryptText(text, PASSWORD)
      await expect(importBackup(phone, file, PASSWORD, 'real')).rejects.toThrow('cannot read')
    }
    expect(await phone.recurring.count()).toBe(0)
  })

  describe('made by a dev app', () => {
    const send = async (from: AppKind, to: AppKind) => {
      const { file } = await exportBackup(laptop, PASSWORD, from)
      return importBackup(phone, file, PASSWORD, to)
    }

    it('is refused by the real app, which stays as it was', async () => {
      const id = await saveRecurring(laptop, null, carTax)
      await copy(laptop, phone)
      await saveRecurring(laptop, id, { ...carTax, name: 'Changed while testing' })
      await saveRecurring(laptop, null, { ...carTax, name: 'Another' })
      const before = await readRecords(phone)
      await expect(send('dev', 'real')).rejects.toThrow(
        'This backup is from a test app. Nothing was imported.',
      )
      expect(await readRecords(phone)).toEqual(before)
    })

    it.each(['dev', 'real'] as const)('a dev app opens one from a %s app', async (from) => {
      await saveRecurring(laptop, null, carTax)
      expect((await send(from, 'dev')).added).toBe(1)
      expect(await readRecords(phone)).toEqual(await readRecords(laptop))
    })
  })

  it('asks for an update when the file is from a newer version', async () => {
    const contents = { version: 1000, exportedAt: 1, somethingNew: [] }
    const file = await encryptText(JSON.stringify(contents), PASSWORD)
    await expect(importBackup(phone, file, PASSWORD, 'real')).rejects.toThrow(
      'Update the app first',
    )
  })

  it('lists a payment of a bill the other device had deleted, but not a later correction', async () => {
    // Each edit comes later than the one before.
    let time = Date.now()
    vi.spyOn(Date, 'now').mockImplementation(() => (time += 1_000))
    const id = await saveRecurring(laptop, null, carTax)
    const old = await saveRecurring(laptop, null, { ...carTax, name: 'Old' })
    const paidOld = await savePayment(laptop, null, { ...carTaxPaid(old), note: 'Old' })
    await copy(laptop, phone)
    await deleteRecurring(laptop, id)
    await deleteRecurring(laptop, old)
    await savePayment(laptop, paidOld, { ...carTaxPaid(old), note: 'Old', amount: money(1) })
    await savePayment(phone, null, carTaxPaid(id))
    expect((await copy(phone, laptop)).toCheck).toEqual([
      'Example car tax, 10 Dec: its bill was deleted',
    ])
    expect((await copy(laptop, phone)).toCheck).toEqual([])
    expect((await copy(phone, laptop)).toCheck).toEqual([])
  })

  it('lists a due date paid on both devices', async () => {
    const id = await saveRecurring(laptop, null, carTax)
    await copy(laptop, phone)
    await savePayment(laptop, null, carTaxPaid(id))
    await savePayment(phone, null, carTaxPaid(id))
    expect((await copy(phone, laptop)).toCheck).toEqual(['Example car tax, due 15 May: paid twice'])
  })

  it('does not take a bill it cannot read for a missing one', async () => {
    const id = await saveRecurring(phone, null, carTax)
    await savePayment(phone, null, carTaxPaid(id))
    await phone.table('recurring').update(id, { name: 1 })
    expect((await copy(laptop, phone)).toCheck).toEqual([])
  })

  it('still imports where a record here cannot be read', async () => {
    await phone.table('payments').put({ id: 'broken', date: '2026-02-01', deletedAt: null })
    await saveRecurring(laptop, null, carTax)
    expect(await copy(laptop, phone)).toMatchObject({ added: 1, toCheck: [] })
  })

  it('still makes a backup when one record cannot be read, and names it', async () => {
    const id = await saveRecurring(laptop, null, carTax)
    await savePayment(laptop, null, carTaxPaid(id))
    const broken = { ...carTaxPaid(id), id: 'broken', note: 'Odd one', amount: { amount: 1.5 } }
    await laptop.table('payments').put(broken)
    const { file, leftOut } = await exportBackup(laptop, PASSWORD, 'real')
    expect(leftOut).toEqual(['Odd one, 10 Dec'])
    await importBackup(phone, file, PASSWORD, 'real')
    expect((await phone.payments.toArray()).map(({ note }) => note)).toEqual(['Example car tax'])
    // Nothing is thrown away here either.
    expect(await laptop.payments.count()).toBe(2)
  })

  it('names a record whose date cannot be read, and still makes a backup', async () => {
    const id = await saveRecurring(laptop, null, carTax)
    for (const date of ['31-01-2026', '2026-13-01', '2026-02-31']) {
      await laptop.table('payments').put({ ...carTaxPaid(id), id: date, note: 'Odd one', date })
    }
    const { file, leftOut } = await exportBackup(laptop, PASSWORD, 'real')
    expect([...leftOut].sort()).toEqual([
      'Odd one, 2026-02-31',
      'Odd one, 2026-13-01',
      'Odd one, 31-01-2026',
    ])
    expect(await copy(laptop, phone)).toMatchObject({ added: 1 })
    expect(file).not.toBe('')
  })

  it('says when something in the file stays deleted here', async () => {
    const id = await saveRecurring(laptop, null, carTax)
    const { file } = await exportBackup(laptop, PASSWORD, 'real')
    await deleteRecurring(laptop, id)
    expect(await importBackup(laptop, file, PASSWORD, 'real')).toMatchObject({
      unchanged: 1,
      stillDeleted: 1,
    })
  })
})
