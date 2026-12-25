import { expect, it } from 'vitest'
import { addBill, newPhone, payBill } from './moments.ts'

/** Half a year of ordinary use on one phone, with the figures worked out by hand. */

it('half a year: paid early, on time and late, a dearer month, and a yearly bill', async () => {
  const phone = await newPhone('2027-01-05T10:00:00+07:00')
  await addBill(phone, 'Internet', '300000', '2027-01-10')
  await addBill(phone, 'Car tax', '2400000', '2027-06-15', 'Every year')
  // 300.000 for February, and a fifth of the car tax. The target also has January's.
  await phone.see('Set aside this month\nRp 780.000\nTarget\n1.080.000')
  await payBill(phone, 'Internet')
  await phone.see('Set aside this month\nRp 780.000\nCar tax')

  await phone.sleepUntil('2027-02-10T10:00:00+07:00')
  await phone.see('Internet\nDue today')
  await payBill(phone, 'Internet')
  await phone.see('Set aside this month\nRp 780.000\nTarget\n1.260.000')

  await phone.sleepUntil('2027-03-20T10:00:00+07:00')
  await phone.see('Missed\nInternet\nDue 10 Mar\n300.000\nleft to pay')
  await phone.see('Rp 780.000\nTarget\n2.040.000')
  await payBill(phone, 'Internet')
  await phone.see('Rp 780.000\nTarget\n1.740.000')
  expect(await phone.text()).not.toContain('Missed')

  // Dearer from April on, so May's costs that too.
  await phone.sleepUntil('2027-04-10T10:00:00+07:00')
  await payBill(phone, 'Internet', '350000')
  await phone.see('Rp 830.000\nTarget\n2.270.000')

  await phone.sleepUntil('2027-05-10T10:00:00+07:00')
  await payBill(phone, 'Internet')
  // All of the car tax is there by the month before it is due.
  await phone.see('Rp 830.000\nTarget\n2.750.000')

  await phone.sleepUntil('2027-06-15T10:00:00+07:00')
  await payBill(phone, 'Internet')
  await payBill(phone, 'Car tax')
  // A twelfth of the next one from now on.
  await phone.see('Set aside this month\nRp 550.000\nInternet\n350.000\nCar tax\n200.000')
  await phone.see('Internet\nDue 10 Jul\n350.000')
})
