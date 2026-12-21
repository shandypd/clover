import { expect, it } from 'vitest'
import { addBill, internetPaid, newPhone, payBill } from './moments.ts'

/** Bills: adding, paying and correcting them. Moments from real use, on the built app. */

it('a first look: the empty page asks for a bill, and a new bill is in sight once saved', async () => {
  const phone = await newPhone()
  await phone.see('Add what you pay again and again')
  await addBill(phone, 'Netflix', '186000', '2027-01-15')
  await phone.see('Set aside each month\nRp 186.000')
  await phone.see('Netflix\nDue 15 Jan\n186.000')
})

it('what to set aside: a missed bill in full by now, and the same each month once paid', async () => {
  const phone = await newPhone('2026-12-20T10:00:00+07:00')
  await addBill(phone, 'Netflix', '186000', '2026-12-15')
  // Saved from December to May.
  await addBill(phone, 'Car tax', '2400000', '2027-06-15', 'Every year')
  // January's Netflix is saved in December, as if December's were paid on time.
  await phone.see('Set aside each month\nRp 586.000\nShould have by 31 Dec\n772.000')
  await phone.see('Missed')
  await payBill(phone, 'Netflix')
  await phone.see('Set aside each month\nRp 586.000\nShould have by 31 Dec\n586.000')
  await phone.see('Netflix\nPaid. Next due 15 Jan\n186.000')
  expect(await phone.text()).not.toContain('Missed')
})

it('just paid: the bill stays in sight and says what is due next', async () => {
  const phone = await newPhone()
  for (const name of ['Gas', 'Phone', 'Rent', 'Water', 'Wifi', 'Zoo']) {
    await addBill(phone, name, '100000', '2026-12-20')
  }
  await payBill(phone, 'Zoo')
  await phone.see('Zoo\nPaid. Next due 20 Jan\n100.000')
  expect(await phone.inSight('Paid. Next due 20 Jan')).toBe(true)
  // Only until something else is opened.
  await phone.tap('Gas')
  await phone.back()
  await phone.see('Zoo\nDue 20 Jan\n100.000')
})

it('a bill paid before it was added: saving counts from that payment, and nothing is missed', async () => {
  const phone = await newPhone('2026-12-21T10:00:00+07:00')
  await phone.tap('Add a bill')
  await phone.fill('Name', 'Car tax')
  await phone.fill('Amount', '2400000')
  await phone.pick('Next due', '2027-03-10')
  await phone.choose('How often', 'Every year')
  await phone.pick('Last paid', '2026-03-10')
  await phone.tap('Save')
  await phone.closed()
  // Saved from March to February, 200.000 a month.
  await phone.see('Set aside each month\nRp 200.000\nShould have by 31 Dec\n2.000.000')
  await phone.see('Car tax\nDue 10 Mar\n2.400.000')
  expect(await phone.text()).not.toContain('Missed')
  await phone.tap('Car tax')
  await phone.see('10 Mar 2026\n12 months from 10 Mar 2026\n2.400.000')
})

it('an ended bill says when it ended, and one still to end says when it ends', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Gym', '300000', '2026-12-20')
  // Its row, as "Gym" alone would find "Pay Gym" first.
  await phone.tap('Gym Due 20 Dec')
  await phone.pick('Ends on', '2027-02-15')
  await phone.tap('Save')
  await phone.closed()
  await payBill(phone, 'Gym')
  await phone.tap('Gym')
  await phone.tap('Pay now')
  await phone.settled()
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Gym\nPaid. Ends 15 Feb')
  await phone.tap('Gym')
  await phone.back()
  await phone.see('Gym\nEnds 15 Feb')
})

it('bills: one row for each, and Pay only on one that is missed or due this month', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Rent', '3000000', '2026-12-20')
  await addBill(phone, 'Old internet', '400000', '2026-12-01')
  await addBill(phone, 'Insurance', '3600000', '2027-03-10')
  const pays = () =>
    phone.read<string[]>(
      `[...document.querySelectorAll('[aria-label^="Pay "]')].map((button) => button.getAttribute('aria-label'))`,
    )
  expect((await pays()).sort()).toEqual(['Pay Old internet', 'Pay Rent'])
  await phone.see('Missed')
  const text = await phone.text()
  expect(text).toContain('Due 20 Dec')
  expect(text).toContain('Due 10 Mar')
  // Insurance is paid early from its own form.
  await phone.tap('Insurance')
  await phone.tap('Pay now')
  await phone.see('Pay Insurance')
})

it('a wrong number of months: the amount follows, and the bill stays monthly', async () => {
  const phone = await newPhone()
  // Dearer than before, so it also sets the price of the next ones.
  await internetPaid(phone, '330000')
  await phone.choose('Pays for', '3 months')
  expect(await phone.value('Amount')).toBe('990.000')
  await phone.choose('Pays for', '1 month')
  expect(await phone.value('Amount')).toBe('330.000')
  await phone.choose('Pays for', '3 months')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Due 18 Mar\n330.000')
  await phone.tap('Internet')
  expect(await phone.value('How often')).toBe('Every month')
  expect(await phone.value('Amount')).toBe('330.000')
})

it('a wrong number of months: an amount typed in the same edit stays', async () => {
  const phone = await newPhone()
  await internetPaid(phone, '300000')
  await phone.fill('Amount', '850000')
  await phone.choose('Pays for', '3 months')
  expect(await phone.value('Amount')).toBe('850.000')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Due 18 Mar\n300.000')
})

it('a wrong price: correcting the payment that set it corrects the next ones', async () => {
  const phone = await newPhone()
  await internetPaid(phone, '3000000')
  await phone.back()
  await phone.see('Due 18 Jan\n3.000.000')
  await phone.tap('Internet')
  await phone.tap('19 Dec Due 18 Dec')
  await phone.settled()
  await phone.fill('Amount', '300000')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Due 18 Jan\n300.000')
})

it('a payment by mistake: deleting it makes the bill due again', async () => {
  const phone = await newPhone()
  await internetPaid(phone, '300000')
  phone.answer = true
  await phone.tap('Delete')
  await phone.closed()
  expect(phone.asked).toEqual(['Delete this payment? Internet shows as unpaid for 18 Dec.'])
  await phone.see('Internet\nDue 18 Dec\n300.000\nMissed')
})

it('a dearer bill: the new price counts from the month the form names', async () => {
  const phone = await newPhone()
  // Added in December, so all of it is saved in December.
  await addBill(phone, 'Car', '2400000', '2027-01-20', 'Every year')
  await phone.see('Set aside each month\nRp 2.400.000')
  await phone.tap('Car')
  await phone.fill('Amount', '3600000')
  await phone.see('Counts from December on.')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Set aside each month\nRp 3.600.000')
  // Missed by February, so a change starts at that payment.
  await phone.sleepUntil('2027-02-05T10:00:00+07:00')
  await phone.reload()
  // Its row, as "Car" alone would find "Pay Car" first.
  await phone.tap('Car Due 20 Jan')
  await phone.fill('Amount', '4800000')
  await phone.see('Counts from January on.')
})

it('bills: a bill due today says so', async () => {
  const phone = await newPhone('2027-01-15T10:00:00+07:00')
  await addBill(phone, 'Rent', '1500000', '2027-01-15')
  await phone.see('Due today')
})

// Not due this month, so that the whole row opens the form and Pay is only in the form.
it('the bill form: Pay now never drops edits without asking', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Rent', '1500000', '2027-01-15')
  await phone.tap('Rent')
  await phone.fill('Name', 'Wifi')
  phone.answer = false
  await phone.tap('Pay now')
  expect(phone.asked).toHaveLength(1)
  expect(await phone.value('Name')).toBe('Wifi')
  phone.answer = true
  await phone.tap('Pay now')
  await phone.see('Pay Rent')
})
