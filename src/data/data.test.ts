import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearedBy } from '../domain/changes.ts'
import { setAside } from '../domain/dues.ts'
import { missedOf, owedInAll } from '../domain/missed.ts'
import { money } from '../domain/money.ts'
import { isoDay } from '../domain/period.ts'
import { bill, carTax, dueDate, payment, records } from '../testData.ts'
import { exportBackup, importBackup, type AppKind } from './backup.ts'
import { CloverDatabase, readRecords } from './db.ts'
import { encryptText } from './encryption.ts'
import {
  addBill,
  correctMissedLeft,
  correctPayment,
  deleteBill,
  deletePayment,
  pay,
  saveBill,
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

const TODAY = '2026-12-18'
const internet = {
  ...carTax,
  name: 'Internet',
  due: '2026-09-20',
  amount: money(300_000),
  everyMonths: 1,
}

const planOf = async (db: CloverDatabase, day = TODAY) => setAside(await readRecords(db), day)
/** What is left of what was missed. */
const leftOn = async (db: CloverDatabase, day = TODAY) =>
  owedInAll(missedOf((await planOf(db, day)).dues)).amount
/** The unpaid due dates, and the price of each. */
const duesOn = async (db: CloverDatabase, day = TODAY) =>
  (await planOf(db, day)).dues.map(({ due, price }) => [due, price.amount])

/** What a form opened now would have seen. */
async function seenOn(db: CloverDatabase, id: string) {
  const { dues } = await planOf(db, isoDay(new Date()))
  const ofBill = dues.filter((due) => due.bill.id === id)
  const [first] = ofBill
  if (!first) throw new Error('Nothing to pay')
  const missed = missedOf(ofBill)[0]
  return {
    missed: missed !== undefined,
    months: first.everyMonths,
    seen: { dueId: first.id, left: missed?.owed ?? first.left },
  }
}

/** Pays from a form opened now, today. */
async function payNow(
  db: CloverDatabase,
  id: string,
  amount: number,
  some: { months?: number; setsPrice?: boolean; clears?: boolean; date?: string } = {},
) {
  const { missed, months, seen } = await seenOn(db, id)
  const date = isoDay(new Date())
  const draft = { date, amount: money(amount), months: missed ? null : months, ...some }
  return pay(db, id, draft, seen)
}

describe('saving', () => {
  it('stores nothing when the entry is invalid', async () => {
    await expect(addBill(laptop, { ...carTax, name: '' })).rejects.toThrow()
    expect(await laptop.bills.count()).toBe(0)
    expect(await laptop.dues.count()).toBe(0)
  })

  it('leaves an untouched bill alone', async () => {
    const id = await addBill(laptop, carTax)
    const before = await readRecords(laptop)
    await saveBill(laptop, id, carTax)
    expect(await readRecords(laptop)).toEqual(before)
  })

  it('refuses a form that was opened before a newer change', async () => {
    const id = await addBill(laptop, carTax)
    const { bills } = await readRecords(laptop)
    const seen = { updatedAt: bills[0]!.updatedAt, due: carTax.due }
    await saveBill(laptop, id, { ...carTax, name: 'First' }, seen)
    await expect(saveBill(laptop, id, { ...carTax, name: 'Second' }, seen)).rejects.toThrow(
      'changed',
    )
    expect((await laptop.bills.get(id))?.name).toBe('First')
  })

  it('does not bring a deleted entry back', async () => {
    const id = await addBill(laptop, carTax)
    await deleteBill(laptop, id)
    await expect(saveBill(laptop, id, carTax)).rejects.toThrow('deleted')
    await expect(
      pay(
        laptop,
        id,
        { date: TODAY, amount: money(1), months: 12 },
        { dueId: `${id}:0`, left: money(6_000_000) },
      ),
    ).rejects.toThrow('deleted')
  })

  it('keeps when a record was added through an edit and a deletion', async () => {
    const added = new Date('2026-03-05T08:00').getTime()
    const id = await on('2026-03-05T08:00', () => addBill(laptop, carTax))
    const paid = await on('2026-03-05T08:00', () => payNow(laptop, id, 6_000_000))
    await on('2026-03-06', () =>
      saveBill(laptop, id, { ...carTax, name: 'Renamed', due: '2028-05-15' }),
    )
    await on('2026-03-06', () => deletePayment(laptop, paid))
    await on('2026-03-06', () => deleteBill(laptop, id))
    const { bills, payments } = await readRecords(laptop)
    for (const record of [...bills, ...payments]) {
      expect(record.createdAt).toBe(added)
      expect(record.updatedAt).toBeGreaterThan(added)
    }
  })
})

describe('paying a bill', () => {
  it('pays the next one due, once from one form', async () => {
    const id = await addBill(laptop, carTax)
    const { seen } = await seenOn(laptop, id)
    const draft = { date: TODAY, amount: carTax.amount, months: 12 }
    await pay(laptop, id, draft, seen)
    await expect(pay(laptop, id, draft, seen)).rejects.toThrow('changed')
    expect(await laptop.payments.count()).toBe(1)
    expect(await duesOn(laptop)).toEqual([['2028-05-15', 6_000_000]])
  })

  it('refuses a day after today, but still corrects one that slipped in', async () => {
    const id = await addBill(laptop, carTax)
    await expect(payNow(laptop, id, 6_000_000, { date: '2026-12-19' })).rejects.toThrow(
      'cannot be in the future',
    )
    expect(await laptop.payments.count()).toBe(0)
    const paid = await payNow(laptop, id, 6_000_000)
    await laptop.payments.update(paid, { date: '2026-12-19' })
    await correctPayment(laptop, paid, { date: '2026-12-19', amount: money(5_000_000) })
    expect((await laptop.payments.get(paid))?.amount).toEqual(money(5_000_000))
  })

  it('makes the bill due again when the payment is deleted', async () => {
    const id = await addBill(laptop, carTax)
    const paid = await payNow(laptop, id, 6_000_000)
    await deletePayment(laptop, paid)
    expect(await duesOn(laptop)).toEqual([['2027-05-15', 6_000_000]])
  })

  it('keeps and corrects payments after the bill was deleted', async () => {
    const id = await addBill(laptop, carTax)
    const paid = await payNow(laptop, id, 6_000_000)
    await deleteBill(laptop, id)
    await correctPayment(laptop, paid, { date: TODAY, amount: money(5_900_000) })
    expect((await laptop.payments.get(paid))?.amount).toEqual(money(5_900_000))
  })

  it('leaves a payment that was saved untouched alone, also once more was missed', async () => {
    const id = await on('2026-09-20', () => addBill(laptop, internet))
    const paid = await on('2026-09-20', () => payNow(laptop, id, 300_000))
    const before = await readRecords(laptop)
    await correctPayment(laptop, paid, { date: '2026-09-20', amount: money(300_000), months: 1 })
    expect(await readRecords(laptop)).toEqual(before)
  })

  it('refuses a next due date that is already paid, and one that was missed', async () => {
    const id = await addBill(laptop, carTax)
    await payNow(laptop, id, 6_000_000)
    await expect(saveBill(laptop, id, { ...carTax, due: '2027-05-15' })).rejects.toThrow(
      'Next due must be after 15 May, which is already paid',
    )
    const late = await addBill(laptop, internet)
    await expect(saveBill(laptop, late, { ...internet, due: '2026-11-20' })).rejects.toThrow(
      'Next due must be after 20 Nov, which was missed',
    )
  })
})

describe('paying what was missed bit by bit', () => {
  it('counts, corrects and deletes each payment', async () => {
    const id = await addBill(laptop, internet)
    const first = await payNow(laptop, id, 100_000)
    const second = await payNow(laptop, id, 300_000)
    expect(await leftOn(laptop)).toBe(500_000)
    await correctPayment(laptop, first, { date: TODAY, amount: money(150_000) })
    expect(await leftOn(laptop)).toBe(450_000)
    await deletePayment(laptop, second)
    expect(await leftOn(laptop)).toBe(750_000)
  })

  it('refuses one from a form opened before something else was paid', async () => {
    const id = await addBill(laptop, internet)
    const { seen } = await seenOn(laptop, id)
    await payNow(laptop, id, 100_000)
    const draft = { date: TODAY, amount: money(900_000), months: null }
    await expect(pay(laptop, id, draft, seen)).rejects.toThrow('changed elsewhere')
    await expect(correctMissedLeft(laptop, id, money(1), seen)).rejects.toThrow('changed elsewhere')
  })

  it('refuses nothing paid, unless nothing is owed', async () => {
    const id = await addBill(laptop, internet)
    await expect(payNow(laptop, id, 0)).rejects.toThrow('Enter an amount above 0')
    const paid = await payNow(laptop, id, 0, { clears: true })
    expect(await leftOn(laptop)).toBe(0)
    expect(clearedBy((await readRecords(laptop)).payments[0]!)).toBe(900_000)
    await deletePayment(laptop, paid)
    expect(await leftOn(laptop)).toBe(900_000)
  })

  it('corrects what is left, and payments still come off it', async () => {
    const id = await addBill(laptop, internet)
    const { seen } = await seenOn(laptop, id)
    await correctMissedLeft(laptop, id, money(950_000), seen)
    const paid = await payNow(laptop, id, 40_000)
    await correctPayment(laptop, paid, { date: TODAY, amount: money(400_000) })
    expect(await leftOn(laptop)).toBe(550_000)
    // What is coming costs what it did.
    expect(await duesOn(laptop)).toContainEqual(['2026-12-20', 300_000])
  })
})

describe('a form for a bill', () => {
  it('cannot undo a due date that was moved elsewhere since', async () => {
    const id = await addBill(laptop, carTax)
    const { bills } = await readRecords(laptop)
    const seen = { updatedAt: bills[0]!.updatedAt, due: carTax.due }
    await saveBill(laptop, id, { ...carTax, due: '2027-08-15' }, seen)
    await expect(saveBill(laptop, id, { ...carTax, name: 'Late' }, seen)).rejects.toThrow(
      'changed elsewhere',
    )
  })

  it('says in plain words that 0 months is not possible', async () => {
    const none = { ...internet, everyMonths: 0 }
    await expect(addBill(laptop, none)).rejects.toThrow('Enter 1 month or more')
    const id = await addBill(laptop, internet)
    await expect(saveBill(laptop, id, none)).rejects.toThrow('Enter 1 month or more')
  })
})

describe('two devices', () => {
  const both = async () => {
    await copy(laptop, phone)
    await copy(phone, laptop)
    expect(await readRecords(phone)).toEqual(await readRecords(laptop))
  }

  it('add up what each paid of what was missed, also when one moved what is coming', async () => {
    const id = await addBill(laptop, internet)
    await payNow(laptop, id, 100_000)
    await copy(laptop, phone)
    await payNow(laptop, id, 200_000)
    await saveBill(phone, id, { ...internet, due: '2027-01-05' })
    await both()
    expect(await leftOn(laptop)).toBe(600_000)
    expect(await duesOn(laptop)).toContainEqual(['2027-01-05', 300_000])
  })

  it('list it when each paid all of it, and nothing is left', async () => {
    const id = await addBill(laptop, internet)
    await copy(laptop, phone)
    await payNow(laptop, id, 900_000)
    await payNow(phone, id, 900_000)
    expect((await copy(phone, laptop)).toCheck).toEqual([
      'Internet: 900.000 more paid than was due',
    ])
    expect(await leftOn(laptop)).toBe(0)
  })

  it('make the same due dates, months after they last met', async () => {
    const id = await addBill(laptop, { ...internet, due: '2026-12-20' })
    await copy(laptop, phone)
    await on('2026-12-20', () => payNow(laptop, id, 300_000))
    await on('2027-01-25', () => payNow(phone, id, 100_000))
    await both()
    // December was paid twice in part, on the other as the oldest one missed. January is still open.
    const { dues } = await readRecords(laptop)
    expect(new Set(dues.map(({ number }) => number)).size).toBe(dues.length)
    expect(await leftOn(laptop, '2027-01-25')).toBe(300_000)
  })

  it('keep an edit over what the other only worked out later', async () => {
    const id = await addBill(laptop, { ...internet, due: '2026-12-20' })
    await copy(laptop, phone)
    await on('2027-01-10', () => saveBill(laptop, id, { ...internet, due: '2027-02-05' }))
    // Storing the due date after December's, which it never edited.
    await on('2027-01-12', () => payNow(phone, id, 300_000))
    await both()
    expect(await duesOn(laptop, '2027-01-12')).toEqual([['2027-02-05', 300_000]])
  })

  it('keep a new price from one, and a payment from the other', async () => {
    const id = await addBill(laptop, { ...internet, due: '2026-12-20' })
    await copy(laptop, phone)
    await on('2026-12-18T13:00', () => payNow(laptop, id, 350_000, { setsPrice: true }))
    await on('2026-12-18T14:00', () => payNow(phone, id, 300_000))
    await both()
    expect(await duesOn(laptop)).toEqual([['2027-01-20', 350_000]])
  })
})

describe('adding a bill paid before', () => {
  const carTax2027 = { ...carTax, due: '2027-03-10', amount: money(2_400_000) }

  it('saves its last payment, and saves for the next one from then', async () => {
    const id = await addBill(laptop, carTax2027, '2026-03-10')
    const { payments } = await readRecords(laptop)
    expect(payments).toMatchObject([
      { billId: id, date: '2026-03-10', amount: money(2_400_000), towardsMissed: false },
    ])
    // Saved from March to February, 200.000 a month, so 10 months by December.
    const plan = await planOf(laptop, '2026-12-21')
    expect([plan.monthly.amount, plan.shouldHave.amount]).toEqual([200_000, 2_000_000])
    expect(plan.dues.map(({ due }) => due)).toEqual(['2027-03-10'])
  })

  it('lets a wrong next due date be corrected to any day after it was paid', async () => {
    const yearly = { ...carTax, due: '2027-12-01' }
    const id = await on('2026-11-20', () => addBill(laptop, yearly, '2025-11-28'))
    await on('2026-11-20', () => saveBill(laptop, id, { ...yearly, due: '2026-11-30' }))
    const { dues } = await planOf(laptop, '2026-11-20')
    expect(dues.map(({ due }) => due)).toEqual(['2026-11-30', '2027-11-30'])
    expect(dues[0]?.overdue).toBe(false)
  })

  it('refuses a last payment after today, or not before the next due date', async () => {
    await expect(addBill(laptop, carTax2027, '2026-12-19')).rejects.toThrow(
      'Last paid cannot be in the future',
    )
    const soon = { ...carTax2027, due: '2026-12-10' }
    await expect(addBill(laptop, soon, '2026-12-10')).rejects.toThrow(
      'Last paid must be before 10 Dec',
    )
    expect(await laptop.bills.count()).toBe(0)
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
    await expect(addBill(laptop, { ...carTax, buffer })).rejects.toThrow('0 to 100')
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
    const id = await addBill(laptop, carTax)
    await payNow(laptop, id, 6_000_000)
    const gone = await addBill(laptop, { ...carTax, name: 'Gone' })
    await deleteBill(laptop, gone)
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
    await addBill(laptop, carTax)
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
    const shared = await addBill(laptop, carTax)
    const gone = await addBill(laptop, { ...carTax, name: 'Gone' })
    const paid = await payNow(laptop, shared, 6_000_000)
    await copy(laptop, phone)
    await saveBill(phone, shared, { ...carTax, name: 'Renamed', due: '2028-05-15' })
    await correctPayment(phone, paid, { date: TODAY, amount: money(5_900_000) })
    await deleteBill(laptop, gone)
    await addBill(laptop, { ...carTax, name: 'New' })

    await copy(laptop, phone)
    await copy(phone, laptop)
    expect(await readRecords(phone)).toEqual(await readRecords(laptop))
    expect((await laptop.bills.get(shared))?.name).toBe('Renamed')
    expect((await laptop.payments.get(paid))?.amount).toEqual(money(5_900_000))
    expect((await laptop.bills.get(gone))?.deletedAt).not.toBeNull()
  })

  it('keeps a payment deleted on one device after the other edited it', async () => {
    const id = await addBill(laptop, carTax)
    const paid = await payNow(laptop, id, 6_000_000)
    await copy(laptop, phone)
    await on('2026-12-18T13:00', () =>
      correctPayment(laptop, paid, { date: TODAY, amount: money(5_900_000) }),
    )
    await on('2026-12-18T14:00', () => deletePayment(phone, paid))
    await copy(phone, laptop)
    await copy(laptop, phone)
    expect((await laptop.payments.get(paid))?.deletedAt).not.toBeNull()
    expect(await readRecords(phone)).toEqual(await readRecords(laptop))
  })

  it('keeps a deletion when the other device only entered a value later', async () => {
    const id = await addBill(laptop, carTax)
    await copy(laptop, phone)
    await deleteBill(phone, id)
    // Later than the deletion by the clock, yet nothing was changed.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1_000)
    await saveBill(laptop, id, carTax)
    await copy(phone, laptop)
    expect((await laptop.bills.get(id))?.deletedAt).not.toBeNull()
  })

  it('hides the data and refuses a wrong password', async () => {
    await addBill(laptop, carTax)
    const { file } = await exportBackup(laptop, PASSWORD, 'real')
    expect(file).not.toContain('Example')
    await expect(importBackup(phone, file, 'wrong', 'real')).rejects.toThrow('Wrong password')
    expect(await phone.bills.count()).toBe(0)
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
    await addBill(laptop, carTax)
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
    expect(await phone.bills.count()).toBe(0)
    const fewer = await encryptText(JSON.stringify(await contentsOf(laptop)), PASSWORD, 100_000)
    expect((await importBackup(phone, fewer, PASSWORD, 'real')).added).toBe(1)
  })

  it('says it cannot tell a wrong password from damage', async () => {
    await addBill(laptop, carTax)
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
    expect(await phone.bills.count()).toBe(0)
  })

  it.each([
    ['an unknown field', { category: 'bills' }],
    ['an amount too large to add up', { amount: money(Number.MAX_SAFE_INTEGER) }],
  ])('imports nothing when one record has %s', async (_name, change) => {
    const good = bill('a')
    const send = async (bad: object) => {
      const contents = {
        version: 1,
        exportedAt: 1,
        ...records({ bills: [good], dues: [dueDate('a'), dueDate('b')] }),
      }
      const bills = [good, { ...good, id: 'b', ...bad }]
      return importBackup(
        phone,
        await encryptText(JSON.stringify({ ...contents, bills }), PASSWORD),
        PASSWORD,
        'real',
      )
    }
    await expect(send(change)).rejects.toThrow('cannot read')
    expect(await phone.bills.count()).toBe(0)
    // Only that change is wrong with the file.
    expect((await send({})).added).toBe(2)
  })

  it('refuses a file with a record twice, or without records', async () => {
    const contents = {
      version: 1,
      exportedAt: 1,
      ...records({ bills: [bill('a')], dues: [dueDate('a')] }),
    }
    const twice = { ...contents, bills: [...contents.bills, ...contents.bills] }
    for (const text of [JSON.stringify(twice), 'not a record']) {
      const file = await encryptText(text, PASSWORD)
      await expect(importBackup(phone, file, PASSWORD, 'real')).rejects.toThrow('cannot read')
    }
    expect(await phone.bills.count()).toBe(0)
  })

  describe('made by a dev app', () => {
    const send = async (from: AppKind, to: AppKind) => {
      const { file } = await exportBackup(laptop, PASSWORD, from)
      return importBackup(phone, file, PASSWORD, to)
    }

    it('is refused by the real app, which stays as it was', async () => {
      const id = await addBill(laptop, carTax)
      await copy(laptop, phone)
      await saveBill(laptop, id, { ...carTax, name: 'Changed while testing' })
      await addBill(laptop, { ...carTax, name: 'Another' })
      const before = await readRecords(phone)
      await expect(send('dev', 'real')).rejects.toThrow(
        'This backup is from a test app. Nothing was imported.',
      )
      expect(await readRecords(phone)).toEqual(before)
    })

    it.each(['dev', 'real'] as const)('a dev app opens one from a %s app', async (from) => {
      await addBill(laptop, carTax)
      expect((await send(from, 'dev')).added).toBe(1)
      expect(await readRecords(phone)).toEqual(await readRecords(laptop))
    })
  })

  it('counts a moved due date as an update of its bill', async () => {
    const id = await addBill(laptop, carTax)
    await copy(laptop, phone)
    await saveBill(laptop, id, { ...carTax, due: '2027-06-15' })
    expect(await copy(laptop, phone)).toMatchObject({ added: 0, updated: 1, unchanged: 0 })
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
    const id = await addBill(laptop, carTax)
    const old = await addBill(laptop, { ...carTax, name: 'Old' })
    const paidOld = await payNow(laptop, old, 6_000_000)
    await copy(laptop, phone)
    await deleteBill(laptop, id)
    await deleteBill(laptop, old)
    await correctPayment(laptop, paidOld, { date: TODAY, amount: money(1) })
    await payNow(phone, id, 6_000_000)
    expect((await copy(phone, laptop)).toCheck).toEqual([
      'Example car tax, 18 Dec: its bill was deleted',
    ])
    expect((await copy(laptop, phone)).toCheck).toEqual([])
    expect((await copy(phone, laptop)).toCheck).toEqual([])
  })

  it('can correct one of two payments that each paid all of what was missed', async () => {
    const id = await addBill(laptop, internet)
    await copy(laptop, phone)
    const mine = await payNow(laptop, id, 900_000)
    await payNow(phone, id, 900_000)
    await copy(phone, laptop)
    await correctPayment(laptop, mine, { date: TODAY, amount: money(50_000) })
    expect(await leftOn(laptop)).toBe(0)
    expect((await copy(phone, laptop)).toCheck).toEqual([])
  })

  it('lists a due date paid on both devices', async () => {
    const id = await addBill(laptop, carTax)
    await copy(laptop, phone)
    await payNow(laptop, id, 6_000_000)
    await payNow(phone, id, 6_000_000)
    expect((await copy(phone, laptop)).toCheck).toEqual([
      'Example car tax: 6.000.000 more paid than was due',
    ])
  })

  it('does not take a bill it cannot read for a missing one', async () => {
    const id = await addBill(phone, carTax)
    await payNow(phone, id, 6_000_000)
    await phone.table('bills').update(id, { name: 1 })
    expect((await copy(laptop, phone)).toCheck).toEqual([])
  })

  it('still imports where a record here cannot be read', async () => {
    await phone.table('payments').put({ id: 'broken', date: '2026-02-01', deletedAt: null })
    await addBill(laptop, carTax)
    expect(await copy(laptop, phone)).toMatchObject({ added: 1, toCheck: [] })
  })

  it('still makes a backup when one record cannot be read, and names it', async () => {
    const id = await addBill(laptop, carTax)
    await payNow(laptop, id, 6_000_000)
    const broken = { ...payment('broken'), billId: id, note: 'Odd one', amount: { amount: 1.5 } }
    await laptop.table('payments').put(broken)
    const { file, leftOut } = await exportBackup(laptop, PASSWORD, 'real')
    expect(leftOut).toEqual(['Odd one, 10 Dec'])
    await importBackup(phone, file, PASSWORD, 'real')
    expect((await phone.payments.toArray()).map(({ note }) => note)).toEqual(['Example car tax'])
    // Nothing is thrown away here either.
    expect(await laptop.payments.count()).toBe(2)
  })

  it('names a record whose date cannot be read, and still makes a backup', async () => {
    const id = await addBill(laptop, carTax)
    for (const date of ['31-01-2026', '2026-13-01', '2026-02-31']) {
      await laptop.table('payments').put({ ...payment(date), billId: id, note: 'Odd one', date })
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
    const id = await addBill(laptop, carTax)
    const { file } = await exportBackup(laptop, PASSWORD, 'real')
    await deleteBill(laptop, id)
    expect(await importBackup(laptop, file, PASSWORD, 'real')).toMatchObject({
      unchanged: 1,
      stillDeleted: 1,
    })
  })
})
