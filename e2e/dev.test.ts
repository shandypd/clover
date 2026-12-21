import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { appName } from '../dev-app/identity.ts'
import { openBrowser, type Browser, type Phone } from './browser.ts'
import { serveApp, type Host } from './serve.ts'

/** The dev app of a feature branch, and that nothing of it reaches the real one. */

const ROOT = join(import.meta.dirname, '..')
const PASSWORD = 'made-up password'
const FIRST_START = 'Add what you pay again and again'

let devApp: Host
let realApp: Host
let browser: Browser
let phones: Phone[] = []

beforeAll(async () => {
  devApp = await serveApp('dist-dev')
  realApp = await serveApp()
  browser = await openBrowser()
})
afterAll(async () => {
  await browser?.close()
  await devApp?.close()
  await realApp?.close()
})
afterEach(async () => {
  const errors = phones.flatMap((phone) => phone.errors)
  await Promise.all(phones.map((phone) => phone.close()))
  phones = []
  expect(errors).toEqual([])
})

async function open(url: string, now?: string): Promise<Phone> {
  const phone = await browser.phone({ url, ...(now && { now }) })
  phones.push(phone)
  return phone
}

const openDev = () => open(devApp.url, '2026-12-19T10:00:00+07:00')

async function loadTypical(phone: Phone) {
  await phone.tap('Backup')
  await phone.tap('Typical')
  await phone.see('Set aside each month')
}

async function seeFilledPages(phone: Phone) {
  for (const name of ['Rent', 'Netflix', 'Health insurance', 'Car tax']) await phone.see(name)
}

/** Stores an entry the pages cannot show, as another branch's format could leave. */
const breakEntries = (phone: Phone) =>
  phone.read(`new Promise((done, fail) => {
    const open = indexedDB.open('clover')
    open.onerror = fail
    open.onsuccess = () => {
      const change = open.result.transaction('recurring', 'readwrite')
      change.objectStore('recurring').put({ id: 'broken', endDate: null, deletedAt: null })
      change.oncomplete = () => { open.result.close(); done(true) }
    }
  })`)

/** Leaves a database that this version cannot open, as its tables have other keys. */
const breakDatabase = (phone: Phone) =>
  phone.read(`new Promise((done, fail) => {
    indexedDB.deleteDatabase('clover').onsuccess = () => {
      const open = indexedDB.open('clover', 1)
      open.onupgradeneeded = () => open.result.createObjectStore('recurring', { keyPath: 'other' })
      open.onerror = fail
      open.onsuccess = () => { open.result.close(); done(true) }
    }
  })`)

describe('sample data', () => {
  it('fills the pages once confirmed', async () => {
    const phone = await openDev()
    await phone.see(FIRST_START)
    phone.answer = false
    await phone.tap('Backup')
    await phone.tap('Typical')
    expect(phone.asked).toEqual(['Replace everything in this app with sample data?'])
    await phone.tap('Bills')
    await phone.see(FIRST_START)
    phone.answer = true
    await loadTypical(phone)
    await seeFilledPages(phone)
  })

  it('replaces entries that break a page', async () => {
    const phone = await openDev()
    await phone.see(FIRST_START)
    await breakEntries(phone)
    await phone.reload()
    await phone.see('This page could not be shown')
    phone.errors.length = 0
    await loadTypical(phone)
    await seeFilledPages(phone)
  })
})

describe('erase everything', () => {
  it('goes back to the first start, with nothing kept', async () => {
    const phone = await openDev()
    await loadTypical(phone)
    await phone.tap('Switch to dark theme')
    await phone.tap('Backup')
    await phone.tap('Erase everything')
    await phone.see(FIRST_START)
    expect(await phone.read('localStorage.length')).toBe(0)
    await phone.tap('Bills')
    expect(await phone.text()).not.toContain('Netflix')
  })

  it.each(['Erase everything', 'Typical'])(
    'the database cannot be opened: "%s" still works',
    async (button) => {
      const phone = await openDev()
      await phone.see(FIRST_START)
      await breakDatabase(phone)
      await phone.reload()
      await phone.see('Your data could not be opened')
      phone.errors.length = 0
      await phone.tap(button)
      await phone.see(button === 'Typical' ? 'Set aside each month' : FIRST_START)
    },
  )
})

describe('update now', () => {
  let folder: string
  let host: Host

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), 'clover-dev-'))
    cpSync(join(ROOT, 'dist-dev'), folder, { recursive: true })
    host = await serveApp(folder)
  })
  afterAll(async () => {
    await host?.close()
    rmSync(folder, { recursive: true, force: true })
  })

  const scriptShown = (phone: Phone) =>
    phone.read<string>(`document.querySelector('script[type=module]').src`)

  /** Waits for the page to run this script. Reading fails for a moment while it reloads. */
  const seeScript = (phone: Phone, name: string) =>
    expect.poll(() => scriptShown(phone).catch(() => ''), { timeout: 5_000 }).toContain(name)

  /** Puts another version online: the same app, with its scripts under other names. */
  function publish(version: string) {
    const assets = join(folder, 'assets')
    const scripts = readdirSync(assets).filter((name) => name.endsWith('.js'))
    const pages = [join(folder, 'index.html'), join(folder, 'sw.js')]
    for (const path of [...pages, ...scripts.map((name) => join(assets, name))]) {
      let text = readFileSync(path, 'utf8')
      for (const name of scripts) text = text.replaceAll(name, `${version}-${name}`)
      writeFileSync(path, text.replace(/const VERSION = '[^']+'/, `const VERSION = '${version}'`))
    }
    for (const name of scripts) renameSync(join(assets, name), join(assets, `${version}-${name}`))
  }

  it('shows a new version at once, and says when there is none or no connection', async () => {
    const phone = await open(host.url)
    await phone.read(`navigator.serviceWorker.ready.then(() => true)`)
    await phone.tap('Backup')
    await phone.tap('Update now')
    await phone.see('This is the newest version.')

    publish('second')
    await phone.tap('Update now')
    await seeScript(phone, 'second')

    // The browser fetches this one by itself, and the page still shows the one before.
    publish('third')
    await phone.read(`navigator.serviceWorker.getRegistration().then((found) => found.update())
      .then(() => new Promise((done) => setTimeout(done, 1000)))`)
    expect(await scriptShown(phone)).toContain('/second-')
    await phone.tap('Update now')
    await seeScript(phone, 'third')

    // Playwright takes only the page off the network, and not the browser's check for a version.
    await host.close()
    await phone.tap('Update now')
    await phone.see('No connection.')
    phone.errors.length = 0
  })
})

it('its backup is marked, and the real app refuses it', async () => {
  const dev = await openDev()
  await loadTypical(dev)
  await dev.tap('Backup')
  await dev.fill('Password, 12+ characters', PASSWORD)
  await dev.fill('Repeat the password', PASSWORD)
  await dev.tap('Export backup')
  const file = await dev.downloaded()
  expect(basename(file)).toContain('clover-dev-')

  const real = await open(realApp.url)
  await real.tap('Backup')
  await real.attach(file)
  await real.fill('Password', PASSWORD)
  await real.tap('Import backup')
  await real.see('This backup is from a test app. Nothing was imported.')
  await real.tap('Bills')
  await real.see(FIRST_START)
})

describe('two apps', () => {
  const read = (folder: string, file: string) => readFileSync(join(ROOT, folder, file))
  const textOf = (folder: string) =>
    readdirSync(join(ROOT, folder), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.endsWith('.png'))
      .map((entry) => readFileSync(join(entry.parentPath, entry.name), 'utf8'))
      .join('\n')

  it('names an app after its branch', () => {
    expect(appName('feature/goals-page')).toBe('Goals page')
    expect(appName('a1b2c3d')).toBe('A1b2c3d')
  })

  it('a dev app has its own name and icons', () => {
    const manifest = JSON.parse(read('dist-dev', 'manifest.webmanifest').toString()) as {
      name: string
      short_name: string
    }
    expect(manifest.name).toBe(`Clover Dev: ${manifest.short_name}`)
    expect(read('dist-dev', 'index.html').toString()).toContain('<title>Clover Dev: ')
    for (const icon of ['icon.svg', 'icon-192.png', 'icon-512.png']) {
      expect(read('dist-dev', icon).equals(read('public', icon)), icon).toBe(false)
    }
  })

  it('the real app has nothing of it', () => {
    const [dev, real] = [textOf('dist-dev'), textOf('dist')]
    for (const words of [
      'Developer',
      'Update now',
      'Erase everything',
      'sample data',
      'Phone plan',
      'Health insurance',
      'Clover Dev',
      'clover-dev',
    ]) {
      // Were a word to change, its absence would say nothing.
      expect(dev, words).toContain(words)
      expect(real, words).not.toContain(words)
    }
    expect(read('dist', 'index.html').toString()).toContain('<title>Clover</title>')
    for (const file of ['manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png']) {
      expect(read('dist', file).equals(read('public', file)), file).toBe(true)
    }
  })
})
