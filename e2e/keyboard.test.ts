import { expect, it } from 'vitest'
import { addBill, newPhone, openPay } from './moments.ts'
import type { Phone } from './browser.ts'

/** The keyboard opens only when a field is tapped. */

/** Whether the cursor is in a field to type in, which is what opens the keyboard. */
const typing = (phone: Phone) =>
  phone.read<boolean>(
    `document.activeElement.matches('input:not([type=radio]):not([type=checkbox]):not([type=date]), textarea')`,
  )

it('a new bill: the cursor waits for a tap on a field', async () => {
  const phone = await newPhone()
  await phone.tap('Add a bill')
  await phone.see('Next due')
  expect(await typing(phone)).toBe(false)
})

it('paying a bill: the amount is filled in, and the cursor waits for a tap', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Rent', '1500000', '2026-12-20')
  await openPay(phone, 'Rent')
  expect(await phone.value('Amount')).toBe('1.500.000')
  expect(await typing(phone)).toBe(false)
})
