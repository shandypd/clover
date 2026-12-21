import { describe, expect, it } from 'vitest'
import { formatMoney, money, parseRupiah } from './money.ts'

describe('money', () => {
  it('rejects fractions and numbers too large to be exact', () => {
    expect(() => money(0.5)).toThrow(RangeError)
    expect(() => money(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError)
  })

  it('formats rupiah the Indonesian way', () => {
    expect(formatMoney(money(1_500_000)).replace(/\s/g, ' ')).toBe('Rp 1.500.000')
  })
})

describe('parseRupiah', () => {
  it('accepts only amounts that can be added up exactly', () => {
    const largest = parseRupiah('10.000.000.000.000')
    if (!largest) throw new Error('refused')
    const sum = Array.from({ length: 500 }, () => largest.amount).reduce((a, b) => a + b)
    expect(money(sum)).toEqual(money(5_000_000_000_000_000))
  })

  it.each(['1500000', '1.500.000', 'Rp 1.500.000', 'Rp1.500.000', ' rp. 1500000 '])(
    'reads %s',
    (text) => expect(parseRupiah(text)).toEqual(money(1_500_000)),
  )

  it.each([
    '',
    'Rp',
    '1.5',
    '1,500',
    '1.500,00',
    '-5000',
    '12.34.567',
    '99999999999999999999',
    '10.000.000.000.001',
  ])('refuses %s', (text) => expect(parseRupiah(text)).toBeNull())
})
