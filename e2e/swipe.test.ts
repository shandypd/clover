import { expect, it } from 'vitest'
import type { Phone } from './browser.ts'
import { addBill, newPhone } from './moments.ts'

/** Swiping a bill to pay it, and the tabs of its sheet. Moments from real use, on the built app. */

/** A phone with Rent due this month, and Insurance later. */
async function phoneWithBills() {
  const phone = await newPhone()
  await addBill(phone, 'Rent', '1500000', '2026-12-22')
  await addBill(phone, 'Insurance', '3600000', '2027-03-10', 'Every year')
  await phone.settled()
  return phone
}

/** The tab that the open sheet shows. */
const tab = (phone: Phone) =>
  phone.read<string>(`document.querySelector('dialog[open] .switch [aria-pressed=true]').innerText`)

/** How far the rows are from where they rest. */
const moved = (phone: Phone) =>
  phone.read<string[]>(
    `[...document.querySelectorAll('.bills li.due')].map((row) => row.style.getPropertyValue('--pulled')).filter(Boolean)`,
  )

it('a swipe to the left opens Pay, and nothing is paid until Save', async () => {
  const phone = await phoneWithBills()
  await phone.swipe('Due 22 Dec', { x: -140 })
  await phone.see('Rent')
  expect(await tab(phone)).toBe('Pay')
  expect(await phone.value('Amount')).toBe('1.500.000')
  await phone.back()
  await phone.see('Rent\nDue 22 Dec')
  await phone.swipe('Due 22 Dec', { x: -140 })
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Rent\nPaid. Next due 22 Jan')
})

it('a bill for later can be swiped too, to pay it early', async () => {
  const phone = await phoneWithBills()
  await phone.swipe('Due 10 Mar', { x: -140 })
  await phone.see('Insurance')
  expect(await tab(phone)).toBe('Pay')
})

it('a quick flick opens Pay too, though it is short', async () => {
  const phone = await phoneWithBills()
  await phone.swipe('Due 22 Dec', { x: -80 }, 40)
  await phone.see('Pays for')
  expect(await tab(phone)).toBe('Pay')
})

it.each([
  ['a short and slow swipe', { x: -50 }],
  ['a swipe to the right', { x: 140 }],
  ['a slanted scroll', { x: -100, y: -100 }],
])('%s opens nothing, and the row is back in place', async (_, by) => {
  const phone = await phoneWithBills()
  await phone.swipe('Due 22 Dec', by, 700)
  expect(await phone.isOpen()).toBe(false)
  expect(await moved(phone)).toEqual([])
})

it('a tap opens Edit, and the sheet holds still while the tabs are switched', async () => {
  const phone = await phoneWithBills()
  const edges = () =>
    phone.read<number[]>(
      `['dialog[open]', 'dialog[open] .switch', 'dialog[open] .actions'].map((part) => Math.round(document.querySelector(part).getBoundingClientRect().top))`,
    )
  await phone.tap('Rent')
  await phone.settled()
  expect(await tab(phone)).toBe('Edit')
  const before = await edges()
  await phone.tap('Pay')
  expect(await tab(phone)).toBe('Pay')
  expect(await edges()).toEqual(before)
})

it('switching tabs after typing asks first, and "no" keeps what was typed', async () => {
  const phone = await phoneWithBills()
  await phone.tap('Rent')
  await phone.fill('Name', 'House')
  phone.answer = false
  await phone.tap('Pay')
  expect(phone.asked).toEqual(['Leave without saving your changes?'])
  expect(await phone.value('Name')).toBe('House')
  phone.answer = true
  await phone.tap('Pay')
  expect(await tab(phone)).toBe('Pay')
  // What was dropped is not asked about again.
  await phone.tap('Edit')
  await phone.back()
  await phone.closed()
  expect(phone.asked).toHaveLength(2)
})

it('paying with the keyboard open: the amount, the day and Save are in sight', async () => {
  const phone = await phoneWithBills()
  await phone.swipe('Due 22 Dec', { x: -140 })
  await phone.tapField('Amount')
  await phone.height(440)
  await phone.settled()
  // Another amount brings one more choice.
  await phone.fill('Amount', '1600000')
  for (const part of ['Rent', 'Yesterday', 'Pays for', 'Use this amount next time', 'Save']) {
    expect(await phone.inSight(part), part).toBe(true)
  }
})
