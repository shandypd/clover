import { expect, it } from 'vitest'
import { addBill, appUrl, newPhone } from './moments.ts'

/** Finding the way, and what is in sight. Moments from real use, on the built app. */

/** A phone with more bills than fit on the first screen. */
async function phoneWithBills() {
  const phone = await newPhone()
  for (const [index, name] of ['Rent', 'Internet', 'Phone', 'Water', 'Power', 'Gym'].entries()) {
    await addBill(phone, name, '100000', `2027-01-${String(10 + index)}`)
  }
  await addBill(phone, 'Car tax', '2400000', '2027-06-15', 'Every year')
  return phone
}

it('going back: from Settings it returns to Bills, also after a reload, and then leaves', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Rent', '1500000', '2027-01-15')
  await phone.tap('Settings')
  await phone.see('Export')
  await phone.reload()
  await phone.see('Export')
  await phone.back()
  await phone.see('Set aside this month')
  // A sheet closes on back, and the page stays.
  await phone.tap('Rent')
  await phone.back()
  await phone.closed()
  await phone.see('Set aside this month')
})

it('the end of a list: nothing covers it', async () => {
  const phone = await phoneWithBills()
  await phone.toEnd()
  expect(await phone.inSight('Add a bill')).toBe(true)
})

it('a hasty thumb: two taps on the way to a page move once, and never leave the app', async () => {
  const phone = await newPhone()
  // Faster than the page is drawn, as on a slow phone.
  const tapTwice = (name: string) =>
    phone.read(`(() => {
      const button = [...document.querySelectorAll('button')].find((one) => one.ariaLabel?.startsWith('${name}'))
      button.click()
      button.click()
    })()`)
  await tapTwice('Settings')
  await phone.see('Export')
  await phone.back()
  await phone.see('Add what you pay again and again')
  await phone.tap('Settings')
  await phone.see('Export')
  await tapTwice('Back to Bills')
  await phone.see('Add what you pay again and again')
  expect(await phone.read<string>('location.href')).toBe(`${appUrl()}/`)
})

it('a hasty thumb: a second tap on Save does nothing more', async () => {
  const phone = await newPhone()
  await phone.tap('Add a bill')
  await phone.fill('Name', 'Rent')
  await phone.fill('Amount', '1500000')
  await phone.pick('Next due', '2027-01-15')
  await phone.tapTwice('Save', 150)
  expect(await phone.isOpen()).toBe(false)
  await phone.seeNotice('Rent added')
  await phone.tapNotice()
  expect((await phone.text()).match(/Rent/g)).toHaveLength(1)
})

it('moving between pages: each opens at its top', async () => {
  const phone = await phoneWithBills()
  const scrolled = () => phone.read<number>('Math.round(window.scrollY)')
  await phone.tap('Settings')
  await phone.see('Export')
  await phone.settled()
  expect(await scrolled()).toBe(0)
  await phone.toEnd()
  expect(await scrolled()).toBeGreaterThan(0)
  await phone.back()
  await phone.see('Coming up')
  await phone.settled()
  expect(await scrolled()).toBe(0)
})
