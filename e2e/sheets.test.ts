import { expect, it } from 'vitest'
import { addBill, newPhone, openPay } from './moments.ts'

/** Pulling a sheet down, with a real finger. Moments from real use, on the built app. */

const sheetShift = (phone: { read<T>(expression: string): Promise<T> }) =>
  phone.read<string>(`getComputedStyle(document.querySelector('dialog[open]')).translate`)

it('a pull: nothing in the app asks the browser to reload, and a sheet keeps its scroll to itself', async () => {
  const phone = await newPhone()
  await phone.tap('Add a bill')
  await phone.see('How often')
  const behaviours = await phone.read<string[]>(
    `[document.documentElement, document.body, document.querySelector('dialog[open]')].map((element) => getComputedStyle(element).overscrollBehaviorY)`,
  )
  expect(behaviours).toEqual(['none', 'none', 'contain'])
})

it('a pull from the handle closes an empty sheet', async () => {
  const phone = await newPhone()
  await phone.tap('Add a bill')
  await phone.swipe('Handle', { y: 220 })
  await phone.closed()
})

it('a pull from the middle of the sheet closes it too, when it is not scrolled', async () => {
  const phone = await newPhone()
  await phone.tap('Add a bill')
  await phone.swipe('How often', { y: 260 })
  await phone.closed()
})

it('a short pull slides back, and the sheet is as it was', async () => {
  const phone = await newPhone()
  await phone.tap('Add a bill')
  await phone.fill('Amount', '45000')
  await phone.swipe('Handle', { y: 30 }, 600)
  expect(await phone.isOpen()).toBe(true)
  expect(await sheetShift(phone)).toMatch(/^(none|0px( 0px)?)$/)
  expect(await phone.value('Amount')).toBe('45.000')
})

it('a pull after typing asks first, and "no" keeps all of it', async () => {
  const phone = await newPhone()
  await phone.tap('Add a bill')
  await phone.fill('Amount', '45000')
  phone.answer = false
  await phone.swipe('Handle', { y: 220 })
  expect(phone.asked).toEqual(['Discard what you entered?'])
  expect(await phone.isOpen()).toBe(true)
  expect(await sheetShift(phone)).toMatch(/^(none|0px( 0px)?)$/)
  expect(await phone.value('Amount')).toBe('45.000')
  phone.answer = true
  await phone.swipe('Handle', { y: 220 })
  await phone.closed()
})

it('a pull while the content is scrolled down only scrolls it', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Rent', '1500000', '2027-01-15')
  await phone.height(400)
  // An edit is longer than a new bill, with its end and its buffer.
  await phone.tap('Rent')
  await phone.see('Ends on')
  await phone.read(`document.querySelector('dialog[open]').scrollTop = 150`)
  expect(await phone.read<number>(`document.querySelector('dialog[open]').scrollTop`)).toBe(150)
  await phone.swipe('How often', { y: 120 })
  expect(await phone.isOpen()).toBe(true)
  expect(await sheetShift(phone)).toMatch(/^(none|0px( 0px)?)$/)
})

it('a finger that first goes up or sideways leaves the sheet where it is', async () => {
  const phone = await newPhone()
  await phone.tap('Add a bill')
  await phone.swipe('How often', { x: 120, y: 60 })
  expect(await phone.isOpen()).toBe(true)
  await phone.swipe('How often', { y: -40 })
  expect(await phone.isOpen()).toBe(true)
})

it('a swipe that starts on a button does not press it', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Rent', '1500000', '2026-12-18')
  await openPay(phone, 'Rent')
  await phone.swipe('Yesterday', { y: 40 }, 600)
  const pressed = await phone.read<string>(
    `document.querySelector('dialog[open] .day-field [aria-pressed=true]').textContent`,
  )
  expect(pressed).toBe('Today')
})

it('a pull after only changing the day to yesterday asks first', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Rent', '1500000', '2026-12-18')
  await openPay(phone, 'Rent')
  await phone.tap('Yesterday')
  phone.answer = false
  await phone.swipe('Handle', { y: 220 })
  expect(phone.asked).toEqual(['Discard what you entered?'])
  expect(await phone.isOpen()).toBe(true)
})
