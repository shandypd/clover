import 'fake-indexeddb/auto'
import { Dexie } from 'dexie'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { CloverDatabase, readRecords } from '../data/db.ts'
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

/** What the app finds when it opens again. */
async function stored() {
  const db = new CloverDatabase(name)
  try {
    const found = await readRecords(db)
    // The database gives them in the order of their ids.
    for (const list of Object.values(found) as { createdAt: number }[][]) {
      list.sort((a, b) => a.createdAt - b.createdAt)
    }
    return found
  } finally {
    db.close()
  }
}

it('leaves only the new records, however often it is done', async () => {
  const db = new CloverDatabase(name)
  await db.recurring.add(bill('mine'))
  await replaceData(db, sampleData('heavy', TODAY))
  await replaceData(db, typical)
  expect(await stored()).toEqual(typical)
  await replaceData(db, typical)
  expect(await stored()).toEqual(typical)
})

it('keeps what is stored when a new record is not valid', async () => {
  const db = new CloverDatabase(name)
  const mine = bill('mine')
  await db.recurring.add(mine)
  const wrong = records({ recurring: [{ ...mine, everyMonths: 0 }] })
  await expect(replaceData(db, wrong)).rejects.toThrow()
  expect((await readRecords(db)).recurring).toEqual([mine])
  db.close()
})
