import { expect, it } from 'vitest'
import {
  addBill,
  finish,
  internetPaid,
  newPhone,
  openPay,
  payBill,
  showAmounts,
} from './moments.ts'

/** Bills: adding, paying and correcting them. Moments from real use, on the built app. */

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
    'Car tax\n400.000\nNetflix\n186.000\nMissed\nNetflix\nDue 15 Dec\n186.000\nleft to pay',
  )
  await phone.see('As billed\nNetflix\nDue 15 Jan\n186.000\nper month')
  await phone.see('Car tax\nDue 15 Jun\n2.400.000\nper year')
  await payBill(phone, 'Netflix')
  // All of it is this month's, so there is no second figure.
  await phone.see('Set aside this month\nRp 586.000\nCar tax\n400.000')
  await phone.see('Netflix\nDue 15 Jan\n186.000')
  expect(await phone.text()).not.toContain('Missed')
})

it('just paid: the bill stays in sight and says what is due next', async () => {
  const phone = await newPhone()
  for (const name of ['Gas', 'Phone', 'Rent', 'Water', 'Wifi', 'Zoo']) {
    await addBill(phone, name, '100000', '2026-12-20')
  }
  await payBill(phone, 'Zoo')
  await phone.see('Zoo\nDue 20 Jan\n100.000')
  expect(await phone.inSight('Due 20 Jan')).toBe(true)
  // Only until something else is opened.
  await phone.tap('Gas')
  await phone.back()
  await phone.see('Zoo\nDue 20 Jan\n100.000')
})

it.each([
  ['more', '330000', '330.000'],
  ['less', '270000', '270.000'],
])('another amount: paying %s makes it the price of the next ones', async (_, typed, price) => {
  const phone = await newPhone('2026-12-22T10:00:00+07:00')
  await addBill(phone, 'Internet', '300000', '2026-12-26')
  await payBill(phone, 'Internet', typed)
  await phone.see(`Jan\n${price}\nper month`)
  await phone.see(`Set aside this month\nRp ${price}`)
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
  await phone.tap('Pay')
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
  await phone.seeNotice('Gym: 300.000 paid\nEnds 15 Feb')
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
  await finish(phone, 'Save')
  await phone.see('Due 19 Mar\n330.000')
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
  await finish(phone, 'Save')
  await phone.see('Due 19 Mar\n300.000')
})

it('a wrong price: correcting the payment that set it corrects the next ones', async () => {
  const phone = await newPhone()
  await internetPaid(phone, '3000000')
  await phone.back()
  await phone.settled()
  await phone.back()
  await phone.closed()
  await phone.see('Due 19 Jan\n3.000.000')
  await phone.tap('Internet')
  await phone.tap('Pay')
  await phone.tap('19 Dec Due 19 Dec')
  await phone.settled()
  await phone.fill('Amount', '300000')
  await finish(phone, 'Save')
  await phone.see('Due 19 Jan\n300.000')
})

it('a payment by mistake: deleting it makes the bill due again', async () => {
  const phone = await newPhone()
  await internetPaid(phone, '300000')
  phone.answer = true
  await finish(phone, 'Delete')
  expect(phone.asked).toEqual(['Delete this payment? Internet shows as unpaid for 19 Dec.'])
  await phone.see('Internet\nDue today\n300.000')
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
  // Missed by February. A change is for the next one, and leaves that as it was.
  await phone.sleepUntil('2027-02-05T10:00:00+07:00')
  await phone.reload()
  // Its row, as "Car" alone would find "Pay Car" first.
  await phone.tap('Car Due 20 Jan')
  await phone.tap('Edit')
  await phone.fill('Amount', '4800000')
  await phone.see('Counts from February on. What was missed stays as it is.')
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
  expect(before).toContain('Missed\nInternet\nDue 15 Dec\n350.000\nleft to pay')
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
  await addBill(phone, 'Internet', '300000', '2026-12-19')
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
  await phone.tap('Pay')
  await phone.tap('19 Dec Due 19 Dec')
  await phone.settled()
  await finish(phone, 'Save')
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

it('done after correcting a bill that is not missed: no other month is paid', async () => {
  const phone = await newPhone()
  await internetPaid(phone, '300000')
  await phone.tap('Save')
  await phone.see('Edit')
  await phone.settled()
  expect(await phone.value('Amount')).toBe('')
  await phone.tap('Done')
  await phone.closed()
  await phone.see('Internet\nDue 19 Jan\n300.000')
})

it('a free month: a payment of 0 is refused in words, also when it corrects one', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Gym', '200000', '2027-01-10')
  await openPay(phone, 'Gym')
  await phone.fill('Amount', '0')
  await phone.tap('Save')
  await phone.see('Enter an amount above 0')
  await phone.fill('Amount', '250000')
  await phone.tap('Save')
  await phone.closed()
  await phone.tap('Gym')
  await phone.tap('Pay')
  await phone.tap('19 Dec Due 10 Jan')
  await phone.settled()
  await phone.fill('Amount', '0')
  await phone.tap('Save')
  await phone.see('Enter an amount above 0')
})

it('a mistyped year: a payment of more than a year ago is only saved once confirmed', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Internet', '300000', '2026-12-28')
  await openPay(phone, 'Internet')
  await phone.pick('Date', '2006-12-19')
  phone.answer = false
  await phone.tap('Save')
  expect(phone.asked).toEqual(['Paid on 19 Dec 2006? That is more than a year ago.'])
  await phone.pick('Date', '2026-12-18')
  await phone.tap('Save')
  await phone.closed()
  expect(phone.asked).toHaveLength(1)
  await phone.see('Internet\nDue 28 Jan')
})

it('an amount too large: it says what the most is, right under what was typed, until it is changed', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Internet', '300000', '2026-09-20')
  await payBill(phone, 'Internet', '1000')
  await openPay(phone, 'Internet')
  await phone.fill('Amount', '99999999999999999')
  await phone.tap('Save')
  await phone.see('Amount: the most is 10.000.000.000.000')
  const text = await phone.text()
  expect(text.indexOf('the most is')).toBeLessThan(text.indexOf('Paid'))
  await phone.fill('Amount', '1000')
  expect(await phone.text()).not.toContain('the most is')
})

it('a yearly bill missed: the next one says its year, as it is due on the same day', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Car tax', '1200000', '2026-06-10', 'Every year')
  await phone.see('Missed\nCar tax\nDue 10 Jun\n')
  await phone.see('Coming up\nAs billed\nCar tax\nDue 10 Jun 2027\n')
})

it.each([
  ['system-ui'],
  // Phones can have a wide font. One of these is on a Mac, the other on GitHub.
  ['Verdana, "DejaVu Sans"'],
])('the largest text of the phone, in %s: every button is on the screen', async (font) => {
  const phone = await newPhone()
  await addBill(phone, 'Internet', '300000', '2026-12-28')
  await phone.read(`document.documentElement.style.font = '200% ${font}'`)
  const outside = () =>
    phone.read<
      string[]
    >(`[...(document.querySelector('dialog[open]') ?? document).querySelectorAll('button')]
      .filter((button) => button.checkVisibility())
      .filter((button) => {
        const { left, right } = button.getBoundingClientRect()
        return left < 0 || right > 360
      }).map((button) => button.innerText || button.ariaLabel)`)
  await phone.tap('Settings, a backup is due')
  await phone.settled()
  expect(await phone.read<number>('document.documentElement.scrollWidth')).toBe(360)
  expect(await outside()).toEqual([])
  await phone.tap('Back to Bills')
  await phone.tap('Internet Due 28 Dec')
  await phone.settled()
  expect(await outside()).toEqual([])
  await phone.tap('Pay')
  await phone.settled()
  expect(await outside()).toEqual([])
})

it('two quick taps on a bill: the second does nothing in the sheet that opens', async () => {
  const phone = await newPhone()
  for (const name of ['Gas', 'Internet', 'Water'])
    await addBill(phone, name, '300000', '2026-12-28')
  for (const name of ['Gas', 'Internet', 'Water']) {
    await phone.tapTwice(`${name} Due 28 Dec 300.000 per month`)
    // No field has the cursor, so no list, picker or keyboard opened.
    expect(await phone.isOpen()).toBe(true)
    expect(await phone.read(`document.activeElement.matches('input, select')`), name).toBe(false)
    await phone.back()
    await phone.closed()
  }
})

it('less than the price: it says that it counts as paid in full, and what the next ones cost', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Water', '100000', '2026-12-20')
  await openPay(phone, 'Water')
  await phone.fill('Amount', '60000')
  await phone.see('Counts as paid in full. The next ones cost 60.000 too.')
  await phone.tapField('Use this amount next time')
  expect(await phone.text()).not.toContain('The next ones cost')
  await phone.see('Counts as paid in full.')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Water\nDue 20 Jan\n100.000')
})
