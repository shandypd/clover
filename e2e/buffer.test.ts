import { expect, it } from 'vitest'
import type { Phone } from './browser.ts'
import { PASSWORD, addBill, newPhone, openPay, showAmounts, switchBuffer } from './moments.ts'

/** A buffer in case bills go up. Moments from real use, on the built app. */

/** Sets the default buffer, and returns to Bills. */
async function setDefault(phone: Phone, percent: string) {
  await phone.tap('Settings')
  await phone.tap('Default buffer')
  await phone.fill('Percent on top of each price', percent)
  await phone.tap('Save')
  await phone.closed()
  await phone.settled()
  await phone.tap('Back to Bills')
}

/** A phone with a monthly bill of 400.000, due next month. */
async function phoneWithInternet() {
  const phone = await newPhone()
  await addBill(phone, 'Internet', '400000', '2027-01-05')
  await phone.see('Set aside this month\nRp 400.000')
  return phone
}

it('the default buffer: every bill sets aside more, and keeps its real price', async () => {
  const phone = await phoneWithInternet()
  await phone.tap('Settings')
  await phone.see('Default buffer\nIn case bills go up\nNone')
  await phone.back()
  await setDefault(phone, '10')
  await phone.see('Set aside this month\nRp 440.000')
  await phone.see('As billed + buffer\nInternet\nDue 5 Jan\n+10%\n440.000\nper month')
  await phone.tap('Internet')
  expect(await phone.value('Amount')).toBe('400.000')
  expect(await phone.value('Buffer')).toBe('Default (10%)')
  await phone.see('Saves 440.000 for it.')
  await phone.tap('Pay')
  await phone.see('Pays for')
  expect(await phone.value('Amount')).toBe('400.000')
  await phone.back()
  // Emptied, there is none.
  await setDefault(phone, '')
  await phone.see('Set aside this month\nRp 400.000')
  expect(await phone.text()).not.toContain('%')
})

it('one bill: it can have its own buffer, or none', async () => {
  const phone = await phoneWithInternet()
  await setDefault(phone, '10')
  await phone.tap('Internet')
  await phone.choose('Buffer', 'Its own')
  // The field that shows is ready to type in, and not behind Save.
  expect(await phone.focused()).toBe('Percent on top of the price')
  expect(await phone.inSight('Percent on top of the price')).toBe(true)
  await phone.fill('Percent on top of the price', '15')
  await phone.see('Saves 460.000 for it.')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Internet\nDue 5 Jan\n+15%\n460.000\nper month')
  // It stays when the default one changes.
  await setDefault(phone, '20')
  await phone.see('+15%\n460.000\nper month')
  await phone.tap('Internet')
  expect(await phone.value('Percent on top of the price')).toBe('15')
  await phone.choose('Buffer', 'None')
  await phone.tap('Save')
  await phone.closed()
  await phone.see('Set aside this month\nRp 400.000')
  expect(await phone.text()).not.toContain('%')
})

it('a wrong percentage: it says what to type, and keeps what was typed', async () => {
  const phone = await phoneWithInternet()
  await phone.tap('Settings')
  await phone.tap('Default buffer')
  expect(await phone.focused()).toBe('Percent on top of each price')
  await phone.fill('Percent on top of each price', '2,5')
  await phone.tap('Save')
  await phone.see('Percent: enter a whole number from 0 to 100')
  expect(await phone.value('Percent on top of each price')).toBe('2,5')
})

it('one bill: its own buffer left blank is refused, and never becomes the default one', async () => {
  const phone = await phoneWithInternet()
  await phone.tap('Internet')
  await phone.choose('Buffer', 'Its own')
  await phone.fill('Percent on top of the price', ' ')
  await phone.tap('Save')
  await phone.see('Enter: Percent on top of the price')
})

it('comparing bills: the menu can leave the buffer out of every view of Coming up, and to nothing else', async () => {
  const phone = await phoneWithInternet()
  await addBill(phone, 'Water', '100000', '2026-12-15')
  await addBill(phone, 'Car tax', '2000000', '2027-03-12', 'Every year')
  // Without a buffer there is nothing to include.
  await phone.tap('Show amounts')
  expect(await phone.text()).toBe('As billed\nPer month\nPer year')
  await phone.back()
  await setDefault(phone, '10')
  await phone.see('Coming up\nAs billed + buffer')
  const above = (text: string) => text.slice(0, text.indexOf('Coming up'))
  const before = above(await phone.text())
  await phone.see('Internet\nDue 5 Jan\n+10%\n440.000\nper month')
  await phone.see('Car tax\nDue 12 Mar\n+10%\n2.200.000\nper year')
  await showAmounts(phone, 'Per month')
  await phone.see('Coming up\nPer month + buffer')
  await phone.see('Internet\nDue 5 Jan\n+10%\n440.000\nper month')
  await phone.see('Car tax\nDue 12 Mar\n+10%\n183.333\nper month')
  await showAmounts(phone, 'Per year')
  await phone.see('Internet\nDue 5 Jan\n+10%\n5.280.000\nper year')
  await phone.see('Car tax\nDue 12 Mar\n+10%\n2.200.000\nper year')
  // What to set aside and what was missed stay as they are, and Pay has the real price.
  expect(above(await phone.text())).toBe(before)
  expect(before).toContain('Missed\nWater\nDue 15 Dec\n100.000')
  await openPay(phone, 'Internet')
  expect(await phone.value('Amount')).toBe('400.000')
  await phone.back()
  await switchBuffer(phone)
  await phone.see('Internet\nDue 5 Jan\n4.800.000\nper year')
  expect(await phone.text()).not.toContain('%')
})

it('a visit to Settings: Coming up still shows what was chosen, until the app is opened again', async () => {
  const phone = await phoneWithInternet()
  await setDefault(phone, '10')
  await showAmounts(phone, 'Per year')
  await switchBuffer(phone)
  await phone.tap('Settings')
  await phone.see('Default buffer')
  await phone.back()
  await phone.see('Per year\nInternet\nDue 5 Jan\n4.800.000')
  await phone.reload()
  await phone.see('As billed + buffer\nInternet\nDue 5 Jan\n+10%\n440.000')
})

it('the menu for amounts: a tap beside it only closes it', async () => {
  const phone = await phoneWithInternet()
  await phone.tap('Show amounts')
  await phone.see('Per year')
  await phone.tapOver('Due 5 Jan')
  await phone.closed()
  await phone.settled()
  // The bill under the finger did not open.
  expect(await phone.isOpen()).toBe(false)
})

it('large text: a price with its buffer stays inside its row, also beside Pay', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Insurance', '10000000', '2026-12-28', 'Every year')
  await addBill(phone, 'Internet', '400000', '2026-12-29')
  await setDefault(phone, '100')
  await phone.see('+100%')
  await phone.read(`void (document.documentElement.style.fontSize = '200%')`)
  expect(await phone.read<number>('document.documentElement.scrollWidth')).toBe(360)
  const outside = await phone.read<string[]>(`[...document.querySelectorAll('.bills .row')]
    .filter((row) => [...row.querySelectorAll('.amount, .amount span')]
      .some((part) => part.getBoundingClientRect().left < row.getBoundingClientRect().left - 1
        || part.getBoundingClientRect().right > row.getBoundingClientRect().right + 1))
    .map((row) => row.innerText)`)
  expect(outside).toEqual([])
})

it('new phone: a backup brings the default buffer too', async () => {
  const old = await phoneWithInternet()
  await setDefault(old, '10')
  await old.tap('Settings')
  await old.fill('Password, 12+ characters', PASSWORD)
  await old.fill('Repeat the password', PASSWORD)
  await old.tap('Export backup')
  const file = await old.downloaded()
  const phone = await newPhone()
  await phone.tap('Settings')
  await phone.attach(file)
  await phone.fill('Password', PASSWORD)
  await phone.tap('Import backup')
  await phone.see('2 added')
  await phone.tap('Back to Bills')
  await phone.see('Set aside this month\nRp 440.000')
})
