import { expect, it } from 'vitest'
import type { Phone } from './browser.ts'
import { addBill, internetPaid, newPhone, openPay, payBill, showAmounts } from './moments.ts'

/** Bills: adding, paying and correcting them. Moments from real use, on the built app. */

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

it('a first look: the empty page asks for a bill, and a new bill is in sight once saved', async () => {
  const phone = await newPhone()
  await phone.see('Add what you pay again and again')
  await addBill(phone, 'Netflix', '186000', '2027-01-15')
  await phone.see('Set aside this month\nRp 186.000')
  await phone.see('Netflix\nDue 15 Jan\n186.000\nper month')
})

it('what to set aside: a missed bill in full by now, and the same each month once paid', async () => {
  const phone = await newPhone('2026-12-20T10:00:00+07:00')
  await addBill(phone, 'Netflix', '186000', '2026-12-15')
  // Saved from December to May.
  await addBill(phone, 'Car tax', '2400000', '2027-06-15', 'Every year')
  // January's Netflix is saved in December, as if December's were paid on time.
  await phone.see('Set aside this month\nRp 586.000\nTarget\n772.000')
  await phone.see(
    'Car tax\n400.000\nNetflix\n186.000\nMissed\nNetflix\nDue 15 Dec\n186.000\nper month',
  )
  await phone.see('As billed\nNetflix\nDue 15 Jan\n186.000\nper month')
  await phone.see('Car tax\nDue 15 Jun\n2.400.000\nper year')
  await payBill(phone, 'Netflix')
  // All of it is this month's, so there is no second figure.
  await phone.see('Set aside this month\nRp 586.000\nCar tax\n400.000')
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

it('several payments missed: Pay and Save catch up on all of them, and the month asks the same', async () => {
  const phone = await exampleA()
  await phone.see('Missed\nMusic\nSince 20 Sept\n165.000\n3 payments')
  await phone.see('Rp 4.700.000\nTarget\n5.320.000\nRent')
  // One bill, so its own figure is all of it.
  expect(await phone.text()).not.toContain('in all')
  // What comes next has a row of its own, without Pay, as the missed ones are paid first.
  await phone.see('As billed\nMusic\nDue 20 Dec\n55.000\nper month\nInternet')
  // The two taps.
  await openPay(phone, 'Music')
  await phone.see('3 payments, since 20 Sept')
  expect(await phone.value('Amount')).toBe('165.000')
  expect(await phone.value('Pays for')).toBe('3 months')
  expect(await phone.text()).not.toMatch(/Save for the next|Use this amount/)
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Set aside this month\nRp 4.700.000\nTarget\n5.155.000')
  await phone.see('Music\nPaid. Next due 20 Dec\n55.000\nper month')
  expect(await phone.inSight('Paid. Next due 20 Dec')).toBe(true)
  expect(await phone.text()).not.toContain('Missed')
  // Deleting it says that all of them are unpaid again.
  await phone.tap('Music Paid')
  await phone.tap('18 Dec 3 months')
  await phone.settled()
  phone.answer = true
  await phone.tap('Delete')
  await phone.closed()
  expect(phone.asked).toEqual(['Delete this payment? Music shows as unpaid from 20 Sept.'])
  await phone.see('Missed\nMusic\nSince 20 Sept\n165.000\n3 payments')
})

it('several payments missed: paying one or two of them says how many are left', async () => {
  const phone = await exampleA()
  const payOne = async () => {
    await openPay(phone, 'Music')
    await phone.choose('Pays for', '1 month')
    expect(await phone.value('Amount')).toBe('55.000')
    await phone.tap('Save')
    await phone.closed()
  }
  await openPay(phone, 'Music')
  await phone.choose('Pays for', '2 months')
  await phone.see('2 payments, since 20 Sept')
  // Catching up says nothing about the next price, whatever is typed.
  await phone.fill('Amount', '150000')
  expect(await phone.text()).not.toMatch(/Save for the next|Use this amount|less than/)
  await phone.fill('Amount', '100000')
  await phone.see('Both count as paid, for 10.000 less than owed.')
  await phone.back()
  await openPay(phone, 'Music')
  await phone.choose('Pays for', '1 month')
  await phone.see('Due 20 Sept')
  await phone.choose('Pays for', '6 months')
  expect(await phone.value('Amount')).toBe('330.000')
  // Further ahead is possible, but what is missed is no price for later.
  expect(await phone.text()).not.toContain('Save for the next')
  await phone.back()
  await payOne()
  await phone.see('Missed\nMusic\nPaid. Rest since 20 Oct\n110.000\n2 payments')
  await phone.see('Set aside this month\nRp 4.700.000\nTarget\n5.265.000')
  await payOne()
  await phone.see('Missed\nMusic\nPaid. Rest due 20 Nov\n55.000\nper month')
  // Only until something else is opened.
  await phone.tap('Internet Due 22 Dec')
  await phone.back()
  await phone.see('Missed\nMusic\nDue 20 Nov\n55.000')
  // Pay from there starts at what was missed too.
  await phone.tap('Music Due 20 Nov')
  await phone.see('Set aside this month\n55.000\nTarget\n165.000')
  await phone.tap('Pay')
  await phone.see('Due 20 Nov')
  expect(await phone.value('Pays for')).toBe('1 month')
})

/** Types an amount in place of the one filled in, one key at a time as a person does. */
async function typeAmount(phone: Phone, digits: string) {
  await phone.tapField('Amount')
  await phone.press('End')
  while ((await phone.value('Amount')) !== '') await phone.press('Backspace')
  for (const digit of digits) await phone.press(digit)
}

it('a late fee on a missed bill: once unticked, the price and the month stay as they were', async () => {
  const phone = await newPhone('2026-12-22T10:00:00+07:00')
  await addBill(phone, 'Internet', '300000', '2026-12-10')
  await phone.see('Set aside this month\nRp 300.000')
  await openPay(phone, 'Internet')
  await typeAmount(phone, '315000')
  await phone.tapField('Use this amount next time')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Internet\nPaid. Next due 10 Jan\n300.000')
  await phone.see('Set aside this month\nRp 300.000')
})

it.each([
  ['more, on a missed bill', '2026-12-10', '330000', '330.000'],
  ['less, on a missed bill', '2026-12-10', '270000', '270.000'],
  ['more, in time', '2026-12-26', '330000', '330.000'],
  ['less, in time', '2026-12-26', '270000', '270.000'],
])(
  'another amount: paying %s makes it the price of the next ones',
  async (_, due, typed, price) => {
    const phone = await newPhone('2026-12-22T10:00:00+07:00')
    await addBill(phone, 'Internet', '300000', due)
    await payBill(phone, 'Internet', typed)
    await phone.see(`Jan\n${price}\nper month`)
    await phone.see(`Set aside this month\nRp ${price}`)
  },
)

it('part of what was missed: the months follow the amount typed, until they are chosen', async () => {
  const phone = await newPhone('2026-12-18T10:00:00+07:00')
  await addBill(phone, 'Internet', '300000', '2026-09-20')
  await openPay(phone, 'Internet')
  await typeAmount(phone, '350000')
  expect(await phone.value('Pays for')).toBe('3 months')
  await phone.see('All 3 count as paid, for 550.000 less than owed.')
  // Still in sight above the keyboard.
  await phone.height(440)
  expect(await phone.inSight('All 3 count as paid, for 550.000 less than owed.')).toBe(true)
  await phone.height(740)
  await typeAmount(phone, '900000')
  expect(await phone.value('Pays for')).toBe('3 months')
  expect(await phone.text()).not.toContain('less than')
  await typeAmount(phone, '600000')
  expect(await phone.value('Pays for')).toBe('2 months')
  await phone.see('2 payments, since 20 Sept')
  // Chosen, they stay whatever is typed.
  await phone.choose('Pays for', '3 months')
  await typeAmount(phone, '300000')
  expect(await phone.value('Pays for')).toBe('3 months')
  await phone.see('All 3 count as paid, for 600.000 less than owed.')
  phone.answer = true
  await phone.back()
  await phone.closed()
  // One payment's amount pays one.
  await openPay(phone, 'Internet')
  await typeAmount(phone, '300000')
  expect(await phone.value('Pays for')).toBe('1 month')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Missed\nInternet\nPaid. Rest since 20 Oct\n600.000\n2 payments')
})

it('a payment for five months: four can be chosen, and five again', async () => {
  const phone = await newPhone('2026-12-18T10:00:00+07:00')
  await addBill(phone, 'Internet', '300000', '2026-07-20')
  await payBill(phone, 'Internet')
  await phone.tap('Internet Paid')
  await phone.tap('18 Dec 5 months')
  await phone.settled()
  await phone.choose('Pays for', '4 months')
  expect(await phone.value('Amount')).toBe('1.200.000')
  await phone.choose('Pays for', '5 months')
  expect(await phone.value('Amount')).toBe('1.500.000')
})

it('five bills missed: three show, all of them when asked, and one paid in part stays in sight', async () => {
  const phone = await newPhone('2026-12-18T10:00:00+07:00')
  await addBill(phone, 'Music', '55000', '2026-09-20')
  await addBill(phone, 'Building fee', '1200000', '2026-10-05')
  await addBill(phone, 'School fees', '118500000', '2026-11-01', 'Every 6 months')
  await addBill(phone, 'Gym', '350000', '2026-11-28')
  await addBill(phone, 'Electricity', '640000', '2026-12-10')
  await phone.see('Missed\n123.255.000 in all\nMusic\nSince 20 Sept\n165.000\n3 payments')
  await phone.see('School fees\nDue 1 Nov\n118.500.000\nper 6 months\nShow all 5\nComing up')
  await phone.tap('Show all 5')
  await phone.see('Gym\nDue 28 Nov\n350.000\nper month\nElectricity\nDue 10 Dec\n640.000')
  expect(await phone.text()).not.toContain('Show all')
  // Folded again, and Music, paid up to 20 October, goes to the third row. Then below it.
  await phone.reload()
  await phone.see('Show all 5')
  await openPay(phone, 'Music')
  await phone.choose('Pays for', '2 months')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Music\nPaid. Rest due 20 Nov\n55.000')
  await phone.see('Show all 5')
  await openPay(phone, 'Building fee')
  await phone.choose('Pays for', '2 months')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Building fee\nPaid. Rest due 5 Dec\n1.200.000')
  expect(await phone.inSight('Paid. Rest due 5 Dec')).toBe(true)
  expect(await phone.text()).not.toContain('Show all')
})

it('nothing missed: the green card comes first, and says one figure when both are the same', async () => {
  const phone = await newPhone('2026-12-18T10:00:00+07:00')
  await addBill(phone, 'Rent', '3500000', '2027-01-01')
  await addBill(phone, 'Cloud', '45000', '2027-01-15')
  await phone.see('Bills\nSet aside this month\nRp 3.545.000\nRent\n3.500.000\nCloud\n45.000')
  const text = await phone.text()
  expect(text).not.toContain('Missed')
  expect(text).not.toContain('Target')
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
  // Saved from March to February, 200.000 per month.
  await phone.see('Set aside this month\nRp 200.000\nTarget\n2.000.000')
  await phone.see('Car tax\nDue 10 Mar\n2.400.000\nper year')
  expect(await phone.text()).not.toContain('Missed')
  await phone.tap('Car tax')
  await phone.see('10 Mar 2026\n12 months from 10 Mar 2026\n2.400.000')
})

it('an ended bill says when it ended, and one still to end says when it ends', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Gym', '300000', '2026-12-20')
  await phone.tap('Gym Due 20 Dec')
  await phone.pick('Ends on', '2027-02-15')
  await phone.tap('Save')
  await phone.closed()
  await payBill(phone, 'Gym')
  await phone.tap('Gym')
  await phone.tap('Pay')
  await phone.settled()
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Gym\nPaid. Ends 15 Feb')
  await phone.tap('Gym')
  await phone.back()
  await phone.see('Gym\nEnds 15 Feb')
})

it('bills: one row for each, and a mark only on one that is missed or due this month', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Rent', '3000000', '2026-12-20')
  await addBill(phone, 'Old internet', '400000', '2026-12-01')
  await addBill(phone, 'Insurance', '3600000', '2027-03-10')
  const marked = await phone.read<string[]>(
    `[...document.querySelectorAll('.pay-now .list-name')].map((name) => name.innerText)`,
  )
  expect(marked).toEqual(['Old internet', 'Rent'])
  await phone.see('Missed')
  const text = await phone.text()
  expect(text).toContain('Due 20 Dec')
  expect(text).toContain('Due 10 Mar')
  // Insurance is paid early from its own form.
  await phone.tap('Insurance')
  await phone.tap('Pay')
  await phone.see('Pays for')
})

it('a wrong number of months: the amount follows, and the bill stays monthly', async () => {
  const phone = await newPhone()
  // Dearer than before, so also the price of the next ones.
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
  await phone.see('Missed\nInternet\nDue 18 Dec\n300.000')
})

it('a dearer bill: the new price counts from the month the form names', async () => {
  const phone = await newPhone()
  // Added in December, so all of it is saved in December.
  await addBill(phone, 'Car', '2400000', '2027-01-20', 'Every year')
  await phone.see('Set aside this month\nRp 2.400.000')
  await phone.tap('Car')
  await phone.fill('Amount', '3600000')
  await phone.see('Counts from December on.')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Set aside this month\nRp 3.600.000')
  // Missed by February, so a change starts at that payment.
  await phone.sleepUntil('2027-02-05T10:00:00+07:00')
  await phone.reload()
  // Its row, as "Car" alone would find "Pay Car" first.
  await phone.tap('Car Due 20 Jan')
  await phone.fill('Amount', '4800000')
  await phone.see('Counts from January on.')
})

it('a year paid at once, saving for the next: ten months later it still asks the same', async () => {
  const phone = await newPhone('2026-12-22T10:00:00+07:00')
  await addBill(phone, 'Internet', '300000', '2026-12-22')
  await openPay(phone, 'Internet')
  await phone.choose('Pays for', '12 months')
  await phone.fill('Amount', '3000000')
  await phone.tapField('Save for the next 12 months too')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Set aside this month\nRp 250.000')
  await phone.sleepUntil('2027-10-10T10:00:00+07:00')
  await phone.see('Set aside this month\nRp 250.000\nTarget\n2.750.000')
})

it('a dearer bill already paid: the new price counts from this month, not from its due date', async () => {
  const phone = await newPhone('2026-12-22T10:00:00+07:00')
  await addBill(phone, 'Car', '3000000', '2026-12-22', 'Every year')
  await payBill(phone, 'Car')
  await phone.sleepUntil('2027-03-10T10:00:00+07:00')
  await phone.tap('Car')
  await phone.fill('Amount', '3600000')
  await phone.see('Counts from March on.')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Set aside this month\nRp 316.667\nTarget\n1.066.667')
})

it('a payment for several missed ones, corrected: it says what is short, and offers them all', async () => {
  const phone = await newPhone('2026-12-19T10:00:00+07:00')
  await addBill(phone, 'Internet', '300000', '2026-10-18')
  await payBill(phone, 'Internet')
  await phone.tap('Internet')
  await phone.tap('19 Dec 3 months')
  await phone.settled()
  expect(await phone.text()).not.toContain('less than usual')
  await phone.fill('Amount', '300000')
  await phone.see('All 3 count as paid, for 600.000 less than usual.')
  await phone.choose('Pays for', '2 months')
  await phone.see('Both count as paid, for 300.000 less than usual.')
  await phone.fill('Amount', '600000')
  expect(await phone.text()).not.toContain('less than usual')
  await phone.tap('Save')
  await phone.closed()
  // The one it no longer covers is missed again, and can be put back.
  await phone.tap('Internet Due')
  await phone.tap('19 Dec 2 months')
  await phone.settled()
  await phone.choose('Pays for', '3 months')
  expect(await phone.value('Amount')).toBe('900.000')
})

it('bills: a bill due today says so', async () => {
  const phone = await newPhone('2027-01-15T10:00:00+07:00')
  await addBill(phone, 'Rent', '1500000', '2027-01-15')
  await phone.see('Due today')
})

// Not due this month, so that the whole row opens the form and Pay is only in the form.
it('the figure of the month: the bills that make it up, biggest first, adding up to it', async () => {
  const phone = await newPhone()
  const shares = () =>
    phone.read<string>(`document.querySelector('.shares')?.innerText ?? 'no breakdown'`)
  await addBill(phone, 'Rent', '3000000', '2027-01-20')
  expect(await shares()).toBe('no breakdown')
  await addBill(phone, 'Water', '100000', '2027-01-20')
  await addBill(phone, 'Internet', '400000', '2027-01-20')
  await addBill(phone, 'Music', '55000', '2027-01-20')
  await addBill(phone, 'Cloud', '45000', '2027-01-20')
  await phone.see('Set aside this month\nRp 3.600.000')
  const lines = (await shares()).split('\n').filter((line) => line.trim() !== '')
  // 3.000.000, 400.000, 100.000 and 100.000 make the 3.600.000 above.
  expect(lines).toEqual([
    'Rent',
    '3.000.000',
    'Internet',
    '400.000',
    'Water',
    '100.000',
    '2 others',
    '100.000',
  ])
})

it('a yearly bill among monthly ones: its full price in the list, and its share above', async () => {
  const phone = await newPhone('2026-12-18T10:00:00+07:00')
  await addBill(phone, 'Rent', '3500000', '2027-01-01')
  await addBill(phone, 'Internet', '400000', '2027-01-05')
  await addBill(phone, 'Car tax', '3600000', '2027-06-10', 'Every year')
  await phone.see(
    'Set aside this month\nRp 4.500.000\nRent\n3.500.000\n' +
      'Car tax\n600.000\nInternet\n400.000\nComing up',
  )
  await phone.see('Rent\nDue 1 Jan\n3.500.000\nper month\nInternet')
  await phone.see('Car tax\nDue 10 Jun\n3.600.000\nper year')
  await phone.tap('Car tax Due 10 Jun')
  await phone.see('Set aside this month\n600.000')
})

it('comparing bills: the menu shows each amount per month or per year, and Pay the full price', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Internet', '350000', '2026-12-15')
  await addBill(phone, 'Cloud', '459000', '2027-02-10', 'Every 3 months')
  await addBill(phone, 'Domain', '1000000', '2027-03-12', 'Every year')
  await phone.see(
    'Cloud\nDue 10 Feb\n459.000\nper 3 months\nDomain\nDue 12 Mar\n1.000.000\nper year',
  )
  const above = (text: string) => text.slice(0, text.indexOf('Coming up'))
  const before = above(await phone.text())
  await showAmounts(phone, 'Per month')
  await phone.see('Internet\nDue 15 Jan\n350.000\nper month\nCloud\nDue 10 Feb\n153.000\nper month')
  // To the nearest whole.
  await phone.see('Domain\nDue 12 Mar\n83.333\nper month')
  await showAmounts(phone, 'Per year')
  await phone.see(
    'Internet\nDue 15 Jan\n4.200.000\nper year\nCloud\nDue 10 Feb\n1.836.000\nper year',
  )
  await phone.see('Domain\nDue 12 Mar\n1.000.000\nper year')
  // What to set aside and what was missed stay as they are.
  expect(above(await phone.text())).toBe(before)
  expect(before).toContain('Missed\nInternet\nDue 15 Dec\n350.000\nper month')
  await openPay(phone, 'Cloud')
  expect(await phone.value('Amount')).toBe('459.000')
  await phone.back()
  await phone.see('Coming up\nPer year')
  // The app opens on what will be paid.
  await phone.reload()
  await phone.see('459.000\nper 3 months')
  await phone.see('Coming up\nAs billed')
})

it.each([
  ['normal text', '16px system-ui'],
  // As set on the phone, whose font may also be wide. One of these is on a Mac, the other on GitHub.
  ['larger, wide text', '20px Verdana, "DejaVu Sans"'],
])('a long name and a huge price, in %s: all of the price stays on the phone', async (_, font) => {
  const phone = await newPhone()
  // With Pay beside it, the least room a row has: two missed, with their sum, and one due this month.
  for (const [letters, due] of [
    ['Abcdefghij', '2026-11-20'],
    ['Bcdefghijk', '2026-11-20'],
    ['Cdefghijkl', '2026-12-20'],
  ] as const) {
    await addBill(phone, letters.repeat(5), '10000000000000', due, 'Every year')
  }
  // Twelve times as much per year, the widest amount there is.
  await addBill(phone, 'Defghijklm'.repeat(5), '10000000000000', '2026-12-21')
  await showAmounts(phone, 'Per year')
  await phone.see('120.000.000.000.000')
  await phone.see('Missed\n20.000.000.000.000 in all')
  await phone.see('10.000.000.000.000')
  await phone.read(`document.documentElement.style.font = '${font}'`)
  expect(await phone.read<number>('document.documentElement.scrollWidth')).toBe(360)
  const spilling =
    await phone.read<number>(`[...document.querySelectorAll('.bills .row, .missed-head, .coming-head, .hero-target')]
    .flatMap((row) => [...row.children].filter((part) => part.checkVisibility()).filter((part) => {
      const [inner, outer] = [part.getBoundingClientRect(), row.getBoundingClientRect()]
      return inner.left < outer.left - 0.5 || inner.right > outer.right + 0.5
    })).length`)
  expect(spilling).toBe(0)
  // Only a name may be cut short, never a due date.
  const cut = await phone.read<boolean>(`[...document.querySelectorAll('.bills .list-detail')]
    .some((detail) => detail.scrollHeight > detail.clientHeight)`)
  expect(cut).toBe(false)
})

it('a payment opened and saved untouched after its bill was renamed: it does not count as an edit', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Internet', '300000', '2026-12-18')
  await payBill(phone, 'Internet')
  // A newer edit time would win over a real correction from another device.
  const stored = () =>
    phone.read<unknown[]>(`new Promise((done, fail) => {
      const open = indexedDB.open('clover')
      open.onerror = fail
      open.onsuccess = () => {
        const all = open.result.transaction('payments').objectStore('payments').getAll()
        all.onsuccess = () => { open.result.close(); done(all.result) }
      }
    })`)
  const before = await stored()
  await phone.tap('Internet')
  await phone.fill('Name', 'Fibre')
  await phone.tap('Save')
  await phone.closed()
  await phone.tap('Fibre')
  await phone.tap('19 Dec Due 18 Dec')
  await phone.settled()
  await phone.tap('Save')
  await phone.closed()
  expect(before).toHaveLength(1)
  expect(await stored()).toEqual(before)
})

it('a bill just paid, its next due date set back to the paid one: it says so, and saves nothing', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Water', '100000', '2026-12-26')
  await payBill(phone, 'Water')
  await phone.tap('Water')
  await phone.fill('Name', 'Tap water')
  await phone.pick('Next due', '2026-12-26')
  await phone.tap('Save')
  await phone.see('Next due must be after 26 Dec, which is already paid')
  await phone.pick('Next due', '2027-01-26')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Tap water\nDue 26 Jan')
})
