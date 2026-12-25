import 'fake-indexeddb/auto'
import { Dexie } from 'dexie'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { CloverDatabase, readRecords } from '../data/db.ts'
import type { RecordSet } from '../domain/records.ts'
import { bill, records } from '../testData.ts'
import { replaceData } from './replaceData.ts'
import { sampleData } from './sampleData.ts'

const TODAY = '2026-12-20'
const typical = sampleData('typical', TODAY)
let name: string

beforeEach(() => {
  name = `dev-${crypto.randomUUID()}`
})
afterEach(() => Dexie.delete(name))

/** The database gives records in the order of their ids. */
const byId = (all: RecordSet): RecordSet => {
  const sorted = <T extends { id: string }>(list: T[]) =>
    list.toSorted((a, b) => (a.id < b.id ? -1 : 1))
  return {
    ...{ bills: sorted(all.bills), dues: sorted(all.dues) },
    ...{ payments: sorted(all.payments), settings: all.settings },
  }
}

/** What the app finds when it opens again. */
async function stored() {
  const db = new CloverDatabase(name)
  try {
    const found = await readRecords(db)
    return byId(found)
  } finally {
    db.close()
  }
}

it('leaves only the new records, however often it is done', async () => {
  const db = new CloverDatabase(name)
  await db.bills.add(bill('mine'))
  await replaceData(db, sampleData('heavy', TODAY))
  await replaceData(db, typical)
  expect(await stored()).toEqual(byId(typical))
  await replaceData(db, typical)
  expect(await stored()).toEqual(byId(typical))
})

it('keeps what is stored when a new record is not valid', async () => {
  const db = new CloverDatabase(name)
  const mine = bill('mine')
  await db.bills.add(mine)
  const wrong = records({ bills: [{ ...mine, everyMonths: 0 }] })
  await expect(replaceData(db, wrong)).rejects.toThrow()
  expect((await readRecords(db)).bills).toEqual([mine])
  db.close()
})
