import { describe, expect, it } from 'vitest'
import { TABLE_NAMES, recordSetFields } from '../domain/records.ts'
import { lastPayment, setAside } from '../domain/recurring.ts'
import { ruleProblems } from '../domain/rules.ts'
import { sampleData, type SampleSize } from './sampleData.ts'

const SIZES: readonly SampleSize[] = ['typical', 'heavy']

describe.each(SIZES)('%s sample data', (size) => {
  describe.each(['2027-01-01', '2026-12-20', '2028-02-29', '2027-03-31'])('on %s', (today) => {
    const records = sampleData(size, today)

    it('could have been entered by hand, and holds nothing from the future', () => {
      for (const name of TABLE_NAMES)
        expect(() => recordSetFields[name].parse(records[name])).not.toThrow()
      expect(ruleProblems(records, today)).toEqual([])
      const days = [
        ...records.payments.map(({ date }) => date),
        ...records.recurring.map(({ startDate }) => startDate),
      ]
      expect(days.filter((day) => day > today)).toEqual([])
      const midnight = Date.parse(`${today}T00:00:00Z`) - 14 * 3_600_000
      const added = TABLE_NAMES.flatMap((name) => records[name].map(({ createdAt }) => createdAt))
      expect(Math.max(...added)).toBeLessThan(midnight)
    })

    it('has bills paid before, something due within a week, and nothing overdue', () => {
      for (const bill of records.recurring) {
        expect(lastPayment(bill, records.payments), bill.name).toBeDefined()
      }
      const { dues } = setAside(records, today)
      expect(dues.filter(({ overdue }) => overdue)).toEqual([])
      const inAWeek = Date.parse(today) + 7 * 86_400_000
      expect(dues.some(({ due }) => Date.parse(due) <= inAWeek)).toBe(true)
    })

    it('is the same every time', () => {
      expect(sampleData(size, today)).toEqual(records)
    })
  })
})

it('heavy has about five years of payments', () => {
  const { payments } = sampleData('heavy', '2026-12-20')
  const years = new Set(payments.map(({ date }) => date.slice(0, 4)))
  expect(years.size).toBe(6)
})
