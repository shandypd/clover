import { expect, it } from 'vitest'
import { PASSWORD, addBill, newPhone, payBill } from './moments.ts'

/** Backup, import and no signal. Moments from real use, on the built app. */

it('new phone: a backup brings everything back', async () => {
  const old = await newPhone()
  await addBill(old, 'Internet', '300000', '2026-12-18')
  await payBill(old, 'Internet')
  await old.tap('Settings')
  await old.fill('Password, 12+ characters', PASSWORD)
  await old.fill('Repeat the password', PASSWORD)
  await old.tap('Export backup')
  await old.see('Is the new backup in your Downloads?')
  // Not counted until the user has seen the file.
  expect(await old.text()).toContain('Never')
  await old.tap('Yes, it is there')
  await old.see('19 Dec')
  const file = await old.downloaded()

  const phone = await newPhone()
  await phone.tap('Settings')
  await phone.attach(file)
  await phone.fill('Password', PASSWORD)
  await phone.tap('Import backup')
  await phone.see('2 added')
  await phone.tap('Back to Bills')
  await phone.see('Internet\nDue 18 Jan\n300.000')
})

it('import: what happened is on the screen', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Internet', '300000', '2026-12-18')
  await phone.tap('Settings')
  await phone.fill('Password, 12+ characters', PASSWORD)
  await phone.fill('Repeat the password', PASSWORD)
  await phone.tap('Export backup')
  await phone.attach(await phone.downloaded())
  await phone.fill('Password', 'not the password')
  await phone.tap('Import backup')
  await phone.see('Wrong password')
  const top = await phone.read<number>(
    `document.querySelector('.errors').getBoundingClientRect().top`,
  )
  expect(top).toBeGreaterThan(0)
  expect(top).toBeLessThan(600)
})

it('no signal: opens without a connection', async () => {
  const phone = await newPhone(null)
  await phone.read(`navigator.serviceWorker.ready.then(() => true)`)
  await phone.offline()
  await phone.read(`void (document.body.innerHTML = '', location.reload())`)
  await phone.see('Add what you pay again and again')
})

it('backup: still asks whether it was saved after leaving the page', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Internet', '300000', '2026-12-18')
  await phone.tap('Settings')
  await phone.fill('Password, 12+ characters', PASSWORD)
  await phone.fill('Repeat the password', PASSWORD)
  await phone.tap('Export backup')
  await phone.see('Is the new backup in your Downloads?')
  await phone.tap('Back to Bills')
  await phone.tap('Settings')
  await phone.tap('Yes, it is there')
  await phone.see('19 Dec')
})

it('backup: entries that are missing from it stay listed after confirming', async () => {
  const phone = await newPhone()
  await addBill(phone, 'Internet', '300000', '2026-12-18')
  await phone.read(`new Promise((done, fail) => {
    const open = indexedDB.open('clover')
    open.onerror = fail
    open.onsuccess = () => {
      const change = open.result.transaction('payments', 'readwrite')
      change.objectStore('payments').put({ id: 'broken', note: 'Odd one', date: '2026-12-01', deletedAt: 1 })
      change.oncomplete = () => { open.result.close(); done(true) }
    }
  })`)
  await phone.tap('Settings')
  await phone.fill('Password, 12+ characters', PASSWORD)
  await phone.fill('Repeat the password', PASSWORD)
  await phone.tap('Export backup')
  await phone.see('Odd one')
  await phone.tap('Yes, it is there')
  await phone.see('19 Dec')
  expect(await phone.text()).toContain('Odd one')
})
