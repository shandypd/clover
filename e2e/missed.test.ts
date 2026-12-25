import { expect, it } from 'vitest'
import { addBill, finish, newPhone, openPay, payBill } from './moments.ts'

/** Bills that were missed, and paying them bit by bit. Moments from real use, on the built app. */

/** Rent, a car tax, and monthly bills on 18 December, with Music unpaid since 20 September. */
async function exampleA() {
  const phone = await newPhone('2026-12-18T10:00:00+07:00')
  await addBill(phone, 'Rent', '3500000', '2027-01-01')
  await addBill(phone, 'Car tax', '3600000', '2027-06-10', 'Every year')
  await addBill(phone, 'Internet', '400000', '2026-12-22')
  await addBill(phone, 'Phone plan', '100000', '2027-01-05')
  await addBill(phone, 'Music', '55000', '2026-09-20')
  await addBill(phone, 'Cloud', '45000', '2027-01-15')
  return phone
}

/** A phone with Internet, 300.000 a month, missed in September, October and November. */
async function internetMissed() {
  const phone = await newPhone('2026-12-18T10:00:00+07:00')
  await addBill(phone, 'Internet', '300000', '2026-09-20')
  return phone
}

it('several payments missed: Pay and Save clear all of them, and the month asks the same', async () => {
  const phone = await exampleA()
  await phone.see('Missed\nMusic\n3 payments since 20 Sept\n165.000\nleft to pay')
  await phone.see('Rp 4.700.000\nTarget\n5.320.000\nRent')
  // One bill, so its own figure is all of it.
  expect(await phone.text()).not.toContain('in all')
  // What comes next has a row of its own, without Pay, as the missed ones are paid first.
  await phone.see('As billed\nMusic\nDue 20 Dec\n55.000\nper month\nInternet')
  // The two taps, as a missed bill opens on Pay.
  await phone.tap('Music 3 payments')
  await phone.see('3 payments, since 20 Sept')
  await phone.see('Left to pay\n165.000')
  expect(await phone.value('Amount')).toBe('165.000')
  // What is missed says nothing about the next price, or about later months.
  expect(await phone.text()).not.toMatch(/Save for the next|Use this amount|Pays for|Nothing left/)
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Set aside this month\nRp 4.700.000\nTarget\n5.155.000')
  await phone.see('Music\nDue 20 Dec\n55.000\nper month')
  await phone.seeNotice('Music: 165.000 paid\nNext due 20 Dec')
  expect(await phone.text()).not.toContain('Missed')
  // Deleting it says that it is owed again.
  await phone.tap('Music')
  await phone.tap('Pay')
  await phone.tap('18 Dec For what was missed')
  await phone.settled()
  phone.answer = true
  await finish(phone, 'Delete')
  expect(phone.asked).toEqual(['Delete this payment? What it paid of Music is owed again.'])
  await phone.see('Missed\nMusic\n3 payments since 20 Sept\n165.000\nleft to pay')
})

it('missed bills paid bit by bit: each payment comes off what is left, until nothing is', async () => {
  const phone = await internetMissed()
  await openPay(phone, 'Internet')
  await phone.fill('Amount', '100000')
  await phone.see('800.000 left after this.')
  // Still in sight above the keyboard.
  await phone.tapField('Amount')
  await phone.height(440)
  expect(await phone.inSight('800.000 left after this.')).toBe(true)
  await phone.height(740)
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Missed\nInternet\n3 payments since 20 Sept\n800.000\nleft to pay')
  await phone.see('Set aside this month\nRp 300.000\nTarget\n1.400.000')
  await payBill(phone, 'Internet', '300000')
  await phone.see('Internet\n2 payments since 20 Oct\n500.000\nleft to pay')
  // Still so after opening the app again.
  await phone.reload()
  await phone.see('Missed\nInternet\n2 payments since 20 Oct\n500.000\nleft to pay')
  await openPay(phone, 'Internet')
  expect(await phone.value('Amount')).toBe('500.000')
  await phone.fill('Amount', '600000')
  await phone.see('100.000 more than what is left.')
  await phone.fill('Amount', '450000')
  await phone.see('50.000 left after this.')
  await phone.tapField('Nothing left to pay')
  await phone.see('0 left after this.')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Internet\nDue 20 Dec\n300.000')
  await phone.see('Set aside this month\nRp 300.000\nTarget\n600.000')
  expect(await phone.text()).not.toContain('Missed')
})

it('a payment towards what was missed, corrected: what is left follows', async () => {
  const phone = await internetMissed()
  await payBill(phone, 'Internet', '100000')
  await payBill(phone, 'Internet', '200000')
  await phone.tap('Internet')
  await phone.tap('18 Dec For what was missed 100.000')
  await phone.settled()
  await phone.see('Left without it\n700.000')
  await phone.fill('Amount', '150000')
  await phone.see('550.000 left after this.')
  await finish(phone, 'Save')
  await phone.see('Missed\nInternet\n2 payments since 20 Oct\n550.000\nleft to pay')
})

it('several payments corrected in a row: each goes back to the bill, with what is left', async () => {
  const phone = await internetMissed()
  await payBill(phone, 'Internet', '100000')
  await payBill(phone, 'Internet', '300000')
  await phone.tap('Internet')
  await phone.see('Left to pay\n500.000')
  // Asked first, what was typed is dropped.
  await phone.fill('Amount', '7000')
  phone.answer = true
  await phone.tap('18 Dec For what was missed 300.000')
  await phone.settled()
  await phone.tap('Delete')
  await phone.see('Left to pay\n800.000')
  await phone.seeNotice('Payment deleted\n800.000 left to pay')
  // Empty, so that no tap records a payment by mistake.
  expect(await phone.value('Amount')).toBe('')
  expect(await phone.text()).not.toContain('Save')
  await phone.settled()
  await phone.tap('18 Dec For what was missed 100.000')
  await phone.settled()
  await phone.fill('Amount', '250000')
  await phone.tap('Save')
  await phone.see('Left to pay\n650.000')
  await phone.seeNotice('Payment saved\n650.000 left to pay')
  await phone.settled()
  // Going back from one leaves it as it was.
  await phone.tap('18 Dec For what was missed 250.000')
  await phone.settled()
  await phone.back()
  await phone.see('Left to pay\n650.000')
  await phone.back()
  await phone.closed()
  await phone.see('Missed\nInternet\n3 payments since 20 Sept\n650.000\nleft to pay')
})

it('done after a correction: nothing is paid until an amount is typed', async () => {
  const phone = await internetMissed()
  await payBill(phone, 'Internet', '300000')
  await phone.tap('Internet')
  await phone.tap('18 Dec For what was missed 300.000')
  await phone.settled()
  await phone.fill('Amount', '250000')
  await phone.tap('Save')
  await phone.see('Left to pay\n650.000')
  await phone.settled()
  await phone.fill('Amount', '50000')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Missed\nInternet\n2 payments since 20 Oct\n600.000')
  await phone.tap('Internet')
  await phone.tap('18 Dec For what was missed 250.000')
  await phone.settled()
  await phone.back()
  await phone.settled()
  await phone.tap('Done')
  await phone.closed()
  await phone.see('Missed\nInternet\n2 payments since 20 Oct\n600.000')
})

it('many payments: all stay in sight after one is deleted', async () => {
  const phone = await internetMissed()
  for (const amount of ['10000', '20000', '30000', '40000', '50000']) {
    await payBill(phone, 'Internet', amount)
  }
  await phone.tap('Internet')
  await phone.tap('Show all 5')
  await phone.tap('18 Dec For what was missed 20.000')
  await phone.settled()
  phone.answer = true
  await phone.tap('Delete')
  await phone.see('Left to pay\n770.000')
  await phone.see('18 Dec\nFor what was missed\n10.000')
})

it('an ended bill with a payment deleted: it can be paid again', async () => {
  const phone = await newPhone('2026-12-18T10:00:00+07:00')
  await addBill(phone, 'Gym', '300000', '2026-11-20')
  await payBill(phone, 'Gym')
  await phone.tap('Gym')
  await phone.pick('Ends on', '2026-11-25')
  await phone.tap('Save')
  await phone.closed()
  await phone.tap('Gym')
  await phone.tap('18 Dec For what was missed 300.000')
  await phone.settled()
  phone.answer = true
  await phone.tap('Delete')
  await phone.see('Left to pay\n300.000\nAmount')
})

it('a yearly bill missed: it says what is left to pay, and not per year', async () => {
  const phone = await newPhone('2026-12-18T10:00:00+07:00')
  await addBill(phone, 'Car tax', '2400000', '2026-06-10', 'Every year')
  await phone.see('Missed\nCar tax\nDue 10 Jun\n2.400.000\nleft to pay\nComing up')
})

it('a penalty, and a payment typed wrong: what is left can be corrected, and then follows', async () => {
  const phone = await newPhone('2026-12-25T10:00:00+07:00')
  await addBill(phone, 'Internet', '300000', '2026-11-20')
  await openPay(phone, 'Internet')
  await phone.tap('600.000, correct what is left')
  await phone.settled()
  await phone.fill('Left to pay', '0')
  await phone.tap('Save')
  await phone.see('tick Nothing left to pay')
  await phone.fill('Left to pay', '650000')
  await phone.tap('Save')
  // Back on the bill, where a tap to be done pays nothing.
  await phone.see('Left to pay\n650.000')
  await phone.settled()
  expect(await phone.value('Amount')).toBe('')
  await phone.fill('Amount', '40000')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Missed\nInternet\n2 payments since 20 Nov\n610.000\nleft to pay')
  await phone.tap('Internet 2 payments')
  await phone.tap('25 Dec For what was missed 40.000')
  await phone.settled()
  await phone.fill('Amount', '400000')
  await finish(phone, 'Save')
  await phone.see('Missed\nInternet\nDue 20 Dec\n250.000\nleft to pay')
  // The next one costs what it did.
  await phone.see('Internet\nDue 20 Jan\n300.000')
})

it('a month that was never owed: nothing paid, and nothing left', async () => {
  const phone = await internetMissed()
  await openPay(phone, 'Internet')
  await phone.fill('Amount', '0')
  await phone.tap('Save')
  await phone.see('Enter an amount above 0, or tick Nothing left to pay')
  await phone.tapField('Nothing left to pay')
  await phone.tap('Save')
  await phone.closed()
  await phone.seeNotice('Internet cleared\nNext due 20 Dec')
  expect(await phone.text()).not.toContain('Missed')
})

it('what is coming moves and comes less often, and what was missed stays as it was', async () => {
  const phone = await internetMissed()
  await payBill(phone, 'Internet', '400000')
  await phone.tap('Internet')
  await phone.tap('Edit')
  expect(await phone.value('Next due')).toBe('2026-12-20')
  await phone.pick('Next due', '2026-11-20')
  await phone.tap('Save')
  await phone.see('Next due must be after 20 Nov, which was missed')
  await phone.pick('Next due', '2027-01-05')
  await phone.choose('How often', 'Every 3 months')
  await phone.fill('Amount', '850000')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Missed\nInternet\n2 payments since 20 Oct\n500.000\nleft to pay')
  await phone.see('Internet\nDue 5 Jan\n850.000\nper 3 months')
  // A price for 3 months is none for one that was missed.
  await phone.tap('Internet 2 payments')
  await phone.tap('Edit')
  await phone.fill('Amount', '900000')
  await phone.see('Counts from December on. What was missed stays as it is.')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Missed\nInternet\n2 payments since 20 Oct\n500.000\nleft to pay')
  await payBill(phone, 'Internet')
  await phone.see('Internet\nDue 5 Jan\n900.000')
  expect(await phone.text()).not.toContain('Missed')
})

it('a new price while a bill is missed: it is for the next one, and what was missed stays', async () => {
  const phone = await internetMissed()
  await phone.tap('Internet 3 payments')
  await phone.tap('Edit')
  await phone.fill('Amount', '350000')
  await phone.see('Counts from December on. What was missed stays as it is.')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Missed\nInternet\n3 payments since 20 Sept\n900.000\nleft to pay')
  await phone.see('Internet\nDue 20 Dec\n350.000')
})

it('five bills missed: three show, all of them when asked, and one paid in part stays in sight', async () => {
  const phone = await newPhone('2026-12-18T10:00:00+07:00')
  await addBill(phone, 'Music', '55000', '2026-09-20')
  await addBill(phone, 'Building fee', '1200000', '2026-10-05')
  await addBill(phone, 'School fees', '118500000', '2026-11-01', 'Every 6 months')
  await addBill(phone, 'Gym', '350000', '2026-11-28')
  await addBill(phone, 'Electricity', '640000', '2026-12-10')
  await phone.see(
    'Missed\n123.255.000 in all\nMusic\n3 payments since 20 Sept\n165.000\nleft to pay',
  )
  await phone.see('School fees\nDue 1 Nov\n118.500.000\nleft to pay\nShow all 5\nComing up')
  await phone.tap('Show all 5')
  await phone.see('Gym\nDue 28 Nov\n350.000\nleft to pay\nElectricity\nDue 10 Dec\n640.000')
  expect(await phone.text()).not.toContain('Show all')
  // Folded again, and Music, paid up to 20 October, goes to the third row. Then below it.
  await phone.reload()
  await phone.see('Show all 5')
  await openPay(phone, 'Music')
  await phone.fill('Amount', '110000')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Music\nDue 20 Nov\n55.000\nleft to pay')
  await phone.see('Show all 5')
  await openPay(phone, 'Building fee')
  await phone.fill('Amount', '2400000')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Building fee\nDue 5 Dec\n1.200.000\nleft to pay')
  expect(await phone.inSight('Due 5 Dec')).toBe(true)
  expect(await phone.text()).not.toContain('Show all')
})

it('an app left open: a bill missed after it was paid does not say that it was paid', async () => {
  const phone = await newPhone('2026-12-10T10:00:00+07:00')
  await addBill(phone, 'Internet', '300000', '2026-12-12')
  await payBill(phone, 'Internet')
  await phone.sleepUntil('2027-01-13T10:00:00+07:00')
  await phone.see('Missed\nInternet\nDue 12 Jan\n300.000\nleft to pay')
})
