import { afterAll, afterEach, beforeAll, expect } from 'vitest'
import { openBrowser, type Browser, type Phone } from './browser.ts'
import { serveApp, type Host } from './serve.ts'

/**
 * What the moments from real use share: the app, its phones, and how to get to a moment. Importing it
 * opens one browser for that file, and after each test closes its phones and checks for page errors.
 */

export const PASSWORD = 'made-up password'

let server: Host

let browser: Browser

let phones: Phone[] = []

beforeAll(async () => {
  server = await serveApp()
  browser = await openBrowser()
})
afterAll(async () => {
  await browser?.close()
  await server?.close()
})
afterEach(async () => {
  const errors = phones.flatMap((phone) => phone.errors)
  await Promise.all(phones.map((phone) => phone.close()))
  phones = []
  expect(errors).toEqual([])
})

/** Where the app is served. */
export const appUrl = () => server.url

/** A new phone, on Saturday 19 December 2026 unless told otherwise. Null leaves its clock alone. */
export async function newPhone(now: string | null = '2026-12-19T10:00:00+07:00'): Promise<Phone> {
  const phone = await browser.phone({ url: server.url, ...(now && { now }) })
  phones.push(phone)
  return phone
}

/** Adds a bill on the Bills page. How often is every month unless told otherwise. */
export async function addBill(
  phone: Phone,
  name: string,
  amount: string,
  due: string,
  often?: string,
) {
  await phone.tap('Add a bill')
  await phone.fill('Name', name)
  await phone.fill('Amount', amount)
  await phone.pick('Next due', due)
  if (often) await phone.choose('How often', often)
  await phone.tap('Save')
  await phone.closed()
}

/** Chooses what the amounts of Coming up are for, such as "Per month". */
export async function showAmounts(phone: Phone, choice: string) {
  await phone.tap('Show amounts')
  await phone.tap(choice)
  await phone.closed()
}

/** Includes the buffer in the amounts of Coming up, or leaves it out again. */
export async function switchBuffer(phone: Phone) {
  await phone.tap('Show amounts')
  await phone.tap('Include buffer')
  await phone.back()
  await phone.closed()
}

/** Opens a bill on Pay, by tapping its row. The missed one, when it is also coming up. */
export async function openPay(phone: Phone, name: string) {
  await phone.tap(name)
  await phone.tap('Pay')
  await phone.see('Yesterday')
}

/** Pays a bill from its row, with what was typed as the amount, today. */
export async function payBill(phone: Phone, name: string, amount?: string) {
  await openPay(phone, name)
  if (amount) await phone.fill('Amount', amount)
  await phone.tap('Save')
  await phone.closed()
}

/**
 * A phone with Internet, 300.000 a month, just paid on its due date with what was typed, and its
 * payment open. Another amount is the price of the next ones too.
 */
export async function internetPaid(phone: Phone, amount: string) {
  await addBill(phone, 'Internet', '300000', '2026-12-19')
  await openPay(phone, 'Internet')
  await phone.fill('Amount', amount)
  await phone.tap('Save')
  await phone.closed()
  await phone.tap('Internet')
  await phone.tap('Pay')
  await phone.tap('19 Dec Due 19 Dec')
  // Taps are ignored for a moment after the bill's sheet closes, as they may be a second one.
  await phone.settled()
}

/** Saves or deletes a payment opened from its bill, then closes the bill it goes back to. */
export async function finish(phone: Phone, button: 'Save' | 'Delete') {
  await phone.tap(button)
  await phone.see('Edit')
  await phone.settled()
  await phone.back()
  await phone.closed()
}
