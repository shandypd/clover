import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { openBrowser, type Browser, type Phone } from './browser.ts'
import { addBill } from './moments.ts'
import { scriptShown, seeScript, serveChangingApp, type ChangingHost } from './newVersion.ts'

/** How a new version of the real app reaches a phone that has it, with its entries kept. */

let browser: Browser
let host: ChangingHost
let phone: Phone

beforeAll(async () => {
  browser = await openBrowser()
})
afterAll(() => browser?.close())
beforeEach(async () => {
  host = await serveChangingApp('dist')
  phone = await browser.phone({ url: host.url, now: '2026-12-19T10:00:00+07:00' })
  await phone.read(`navigator.serviceWorker.ready.then(() => true)`)
  await addBill(phone, 'Internet', '300000', '2026-12-25')
})
afterEach(async () => {
  const { errors } = phone
  await phone.close()
  await host.close()
  expect(errors).toEqual([])
})

const comeBack = () => phone.read(`void document.dispatchEvent(new Event('visibilitychange'))`)
const openAgain = () => phone.read(`void setTimeout(() => location.reload())`)
/** The versions of the app stored on the phone. */
const stored = () => phone.read<string[]>(`caches.keys()`)

it('fetches a new version on coming back, and shows it the next time, also offline', async () => {
  host.publish('second')
  await comeBack()
  await expect.poll(stored, { timeout: 5_000 }).toEqual(['clover-second'])
  // Nothing changes under someone's hands.
  expect(await scriptShown(phone)).not.toContain('second')
  await phone.see('Internet')

  await phone.offline()
  await openAgain()
  await seeScript(phone, 'second')
  await phone.see('Internet')
})

it('keeps the version it has when a new one is only partly there', async () => {
  const before = await scriptShown(phone)
  host.publish('second')
  host.loseScripts()
  // Waits until the phone has tried it and given up.
  const gaveUp = await phone.read<boolean>(`navigator.serviceWorker.getRegistration()
    .then((found) => found.update())
    .then(({ installing }) => new Promise((done) => {
      if (!installing) return done(false)
      installing.addEventListener('statechange', () => done(installing.state === 'redundant'))
    }))`)
  expect(gaveUp).toBe(true)
  await phone.offline()
  await openAgain()
  await phone.see('Internet')
  expect(await scriptShown(phone)).toBe(before)
})
