import { describe, expect, it } from 'vitest'
import { bill, deleted, payment, records } from '../testData.ts'
import { backupDue } from './backupReminder.ts'

// Noon on the device's own clock, so the day is the same wherever the tests run.
const exported = new Date(2026, 10, 19, 12).toISOString()

const some = records({ recurring: [bill('r')] })

describe('the backup reminder', () => {
  it('waits until there is something to lose', () => {
    expect(backupDue(null, records({}), '2026-12-19')).toBeNull()
    expect(backupDue(exported, records({}), '2027-12-19')).toBeNull()
  })

  it('counts every kind of entry, but not deleted ones', () => {
    const gone = { ...bill('r'), ...deleted }
    expect(backupDue(null, records({ recurring: [gone] }), '2026-12-19')).toBeNull()
    const paid = records({ recurring: [gone], payments: [payment('a')] })
    expect(backupDue(null, paid, '2026-12-19')).toBe('never')
  })

  it('asks for a first backup', () => {
    expect(backupDue(null, some, '2026-12-19')).toBe('never')
    expect(backupDue('damaged', some, '2026-12-19')).toBe('never')
  })

  it('comes back once the last backup is over 30 days old', () => {
    expect(backupDue(exported, some, '2026-11-19')).toBeNull()
    expect(backupDue(exported, some, '2026-12-19')).toBeNull()
    expect(backupDue(exported, some, '2026-12-20')).toBe('old')
  })
})
