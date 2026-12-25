import { expect, it } from 'vitest'
import { addBill, newPhone, payBill } from './moments.ts'

/** The message at the top that says what was just done. */

it('says what was done to a bill, and goes by itself or with a tap', async () => {
  const phone = await newPhone('2026-12-18T10:00:00+07:00')
  await addBill(phone, 'Internet', '300000', '2026-10-20')
  await phone.seeNotice('Internet added')
  await payBill(phone, 'Internet', '100000')
  await phone.seeNotice('Internet: 100.000 paid\n500.000 left to pay')
  await phone.tapNotice()
  expect(await phone.notice()).toBe('')
  // The tap was not also for what lies under it.
  expect(await phone.isOpen()).toBe(false)
  await phone.tap('Internet')
  await phone.tap('Edit')
  await phone.fill('Name', 'Fibre')
  await phone.tap('Save')
  await phone.seeNotice('Fibre saved')
  await phone.tap('Fibre')
  // Opening something else takes it away too.
  expect(await phone.notice()).toBe('')
  await phone.tap('Edit')
  phone.answer = true
  await phone.tap('Delete')
  await phone.seeNotice('Fibre deleted')
  await phone.seeNotice('')
})

it('can be tapped away over an open bill, which stays open', async () => {
  const phone = await newPhone('2026-12-18T10:00:00+07:00')
  await addBill(phone, 'Internet', '300000', '2026-10-20')
  await payBill(phone, 'Internet', '100000')
  await phone.tap('Internet')
  await phone.settled()
  await phone.tap('18 Dec For what was missed 100.000')
  await phone.settled()
  phone.answer = true
  await phone.tap('Delete')
  await phone.seeNotice('Payment deleted\n600.000 left to pay')
  await phone.settled()
  await phone.tapNotice()
  expect(await phone.notice()).toBe('')
  await phone.see('Left to pay\n600.000')
})
