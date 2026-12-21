import { describe, expect, it } from 'vitest'
import { groupThousands } from './formInput.ts'

describe('form input', () => {
  it('shows thousands as they are typed, and never turns a decimal into a larger amount', () => {
    expect(
      ['1', '1500', '1.5000', '1.500.00', '0012'].map((typed) => groupThousands(typed)),
    ).toEqual(['1', '1.500', '15.000', '150.000', '12'])
    expect(groupThousands('45rb')).toBe('45rb')
    expect(groupThousands('12.50', true)).toBe('12.50')
    expect(groupThousands('12500', true)).toBe('12.500')
  })
})
