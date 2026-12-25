import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  chromium,
  type Browser as Chrome,
  type BrowserContext,
  type Locator,
  type Page,
} from 'playwright-core'

/**
 * Opens the installed Chrome as a phone, through Playwright. Every phone starts with nothing stored.
 * Taps are touches that wait until a finger could land, so something covered or off the screen
 * cannot be tapped.
 */

const WAIT_MS = 5_000
/** Long enough for a sheet to open. */
const SHEET_MS = 1_000
/** Just after a sheet closes the app ignores taps, as the second of two quick ones. */
const STRAY_TAP_MS = 400
const WIDTH = 360
const FIELDS = 'input:not([type=radio]), select'

// What runs in the page, which this file has no types for.
interface Input {
  value: string
  selectedOptions?: { text: string }[]
  dispatchEvent(event: object): void
}
declare const HTMLInputElement: { prototype: object }
interface Element {
  contains(other: Element): boolean
  closest(selector: string): Element | null
  getBoundingClientRect(): { left: number; top: number; width: number; height: number }
}
declare const document: {
  elementFromPoint(x: number, y: number): Element | null
  querySelectorAll(selector: string): Iterable<{ innerText: string }> & { length: number }
  body: { innerText: string }
}
declare const Event: new (type: string, init?: object) => object

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export interface PhoneOptions {
  /** The address to open. */
  url: string
  /** What the phone's clock says when it opens, such as 2026-12-19T10:00:00+07:00. */
  now?: string
  dark?: boolean
  /** Lets the page move. Off by default, as a phone asking for less motion. */
  motion?: boolean
}

export class Phone {
  /** Errors from the page, such as one thrown or a page the policy blocked. Anything here is a fault. */
  readonly errors: string[] = []
  /** What to answer when the app asks, such as whether to delete something. */
  answer = true
  /** Every such question so far. */
  readonly asked: string[] = []
  readonly #page: Page
  readonly #context: BrowserContext
  readonly #files: string[] = []
  readonly #folder: string
  /** How many sheets were open at the last tap. */
  #sheets = 0

  constructor(context: BrowserContext, page: Page, folder: string) {
    this.#context = context
    this.#page = page
    this.#folder = folder
    page.on('pageerror', (error) => this.errors.push(String(error)))
    page.on('console', (message) => {
      if (message.type() === 'error') this.errors.push(message.text())
    })
    page.on('dialog', (dialog) => {
      this.asked.push(dialog.message().replaceAll('\u00a0', ' '))
      void (this.answer ? dialog.accept() : dialog.dismiss())
    })
    page.on('download', (download) => {
      const path = join(folder, `${this.#files.length}-${download.suggestedFilename()}`)
      void download.saveAs(path).then(() => this.#files.push(path))
    })
  }

  /** Puts the phone away, with everything stored on it. */
  close = async () => {
    await this.#context.close()
    rmSync(this.#folder, { recursive: true, force: true })
  }

  /** Where taps and fields are found: the open dialog if any, else the page. */
  async #root(): Promise<Page | Locator> {
    const dialogs = this.#page.locator('dialog[open]')
    return (await dialogs.count()) > 0 ? dialogs.last() : this.#page
  }

  /** Tries each way of naming something in turn, and says what is on screen when none is found. */
  async #find(what: string, ways: (root: Page | Locator) => Locator[]): Promise<Locator> {
    const end = Date.now() + WAIT_MS
    for (;;) {
      for (const way of ways(await this.#root())) {
        // A sheet keeps the kinds of entry that are not shown, with fields of the same name.
        const shown = way.filter({ visible: true })
        if ((await shown.count()) > 0) return shown.first()
      }
      if (Date.now() > end) throw new Error(`Cannot find ${what}. On screen:\n${await this.text()}`)
      await pause(50)
    }
  }

  /** Ways to name a field of a kind: by its own label, or by the name over it. */
  #fieldWays = (label: string, kind: string) => (root: Page | Locator) => [
    root.locator(kind).and(root.getByLabel(label, { exact: true })),
    root
      .locator('label')
      .filter({
        has: this.#page
          .locator('span')
          .filter({ hasText: new RegExp(`^\\s*${escape(label)}\\s*$`) }),
      })
      .locator(kind),
  ]

  #field = (label: string, kind = FIELDS) => this.#find(`"${label}"`, this.#fieldWays(label, kind))

  /** The value of an expression in the page. */
  read<T>(expression: string): Promise<T> {
    return this.#page.evaluate<T>(expression)
  }

  /** The text on the screen: the open dialog's, or the page's. */
  text = () =>
    this.read<string>(
      `([...document.querySelectorAll('dialog[open]')].pop() ?? document.body).innerText.replaceAll('\\u00a0', ' ')`,
    )

  /** Taps a button or a choice by its name. */
  async tap(name: string): Promise<void> {
    const ways = (root: Page | Locator) => [
      root.getByRole('button', { name, exact: true }),
      root
        .locator('summary, label.choice')
        .filter({ hasText: new RegExp(`^\\s*${escape(name)}\\s*$`) }),
      // A row, named by its first line.
      root.getByRole('button', { name: new RegExp(`^${escape(name)}(?![a-z0-9])`) }),
    ]
    await this.#afterSheet()
    const button = await this.#find(`"${name}"`, ways)
    // A sheet that was still opening lies over what was found, and may have one of the same name.
    await button.tap({ timeout: SHEET_MS }).catch(async () => {
      await (await this.#find(`"${name}"`, ways)).tap({ timeout: WAIT_MS })
    })
  }

  /** Waits as long as a person would after a sheet opened or closed. */
  async #afterSheet(): Promise<void> {
    const open = await this.#page.locator('dialog[open]').count()
    if (open !== this.#sheets) await pause(STRAY_TAP_MS)
    this.#sheets = open
  }

  /** Taps a button twice in the same spot, as a hasty thumb does, whatever is there by then. */
  async tapTwice(name: string, between = 60): Promise<void> {
    await this.#afterSheet()
    const button = await this.#find(`"${name}"`, (root) => [
      root.getByRole('button', { name, exact: true }),
    ])
    // Still, so that a sheet that slides in does not move from under the thumb.
    await pause(SHEET_MS)
    const box = await button.boundingBox()
    if (!box) throw new Error(`"${name}" is not on the screen`)
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    await this.#page.touchscreen.tap(x, y)
    await pause(between)
    await this.#page.touchscreen.tap(x, y)
    await pause(SHEET_MS)
  }

  /** Taps where something of the page is, also when a menu or a sheet lies over the page. */
  async tapOver(text: string): Promise<void> {
    const box = await this.#page.getByText(text, { exact: true }).last().boundingBox()
    if (!box) throw new Error(`"${text}" is not on the screen`)
    await this.#page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  }

  /**
   * Puts a finger on something and moves it by that much in `ms`, as a thumb does, before lifting
   * it. Named as a button, a text or a field, or "Handle" for the top of the open sheet. Needs a
   * sheet or page that listens to touches, which a mouse does not make.
   */
  async swipe(from: string, by: { x?: number; y?: number }, ms = 300): Promise<void> {
    await this.#afterSheet()
    const start = await this.#startOf(from)
    const [dx, dy] = [by.x ?? 0, by.y ?? 0]
    const steps = Math.max(2, Math.round(ms / 16))
    const cdp = await this.#context.newCDPSession(this.#page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
      })
    try {
      await touch('touchStart', start.x, start.y)
      for (let step = 1; step <= steps; step++) {
        await pause(ms / steps)
        await touch('touchMove', start.x + (dx * step) / steps, start.y + (dy * step) / steps)
      }
      await touch('touchEnd', 0, 0)
    } finally {
      await cdp.detach()
    }
    await pause(100)
  }

  async #startOf(from: string): Promise<{ x: number; y: number }> {
    if (from === 'Handle') {
      const box = await this.#page.locator('dialog[open]').last().boundingBox()
      if (!box) throw new Error('No sheet is open')
      return { x: box.x + box.width / 2, y: box.y + 8 }
    }
    const found = await this.#find(`"${from}"`, (root) => [
      root.getByRole('button', { name: from, exact: true }),
      root.getByText(from, { exact: true }).and(root.locator(':not(option)')),
      root.getByLabel(from, { exact: true }),
    ])
    const box = await found.boundingBox()
    if (!box) throw new Error(`"${from}" is not on the screen`)
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }

  /** Types where the cursor already is, as after opening a form. */
  type = (text: string) => this.#page.keyboard.insertText(text)

  /** Touches a field, as a thumb does, to put the cursor in it. */
  async tapField(label: string): Promise<void> {
    await (await this.#field(label)).tap({ timeout: WAIT_MS })
  }

  /** Replaces what a field holds. */
  async fill(label: string, text: string): Promise<void> {
    await (await this.#field(label)).fill(text, { timeout: WAIT_MS })
  }

  /** Picks a day such as 2026-12-18. */
  async pick(label: string, day: string): Promise<void> {
    const field = await this.#field(label, 'input[type=date]')
    // Past React's own record of the value, so that it sees the change.
    await field.evaluate((element: Input, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        element,
        value,
      )
      element.dispatchEvent(new Event('input', { bubbles: true }))
    }, day)
  }

  /** Picks an option of a list. */
  async choose(label: string, option: string): Promise<void> {
    const list = await this.#field(label, 'select')
    await list.selectOption({ label: option }, { timeout: WAIT_MS })
  }

  /** What a field shows while empty. */
  async placeholder(label: string): Promise<string> {
    const field = await this.#field(label)
    return (await field.getAttribute('placeholder')) ?? ''
  }

  /** What a field holds, or the option chosen in a list. */
  async value(label: string): Promise<string> {
    const field = await this.#field(label)
    return field.evaluate((element: Input) => element.selectedOptions?.[0]?.text ?? element.value)
  }

  /** The name of the field with the cursor, or of the button with the focus. */
  focused = () =>
    this.read<string>(
      `(() => { const at = document.activeElement; return at.labels?.[0]?.querySelector('span')?.innerText ?? at.getAttribute('aria-label') ?? at.tagName })()`,
    )

  /** The message of what was just done, or nothing. */
  notice = () =>
    this.read<string>(
      `(document.querySelector('.toast:popover-open')?.innerText ?? '').replaceAll('\\u00a0', ' ')`,
    )

  /** Waits for the message of what was just done, which may lie over an open dialog. */
  async seeNotice(wanted: string): Promise<void> {
    const end = Date.now() + WAIT_MS
    while ((await this.notice()) !== wanted) {
      if (Date.now() > end) throw new Error(`Said "${await this.notice()}", not "${wanted}"`)
      await pause(50)
    }
  }

  /** Taps where the message is, also when an open dialog is what takes the tap. */
  async tapNotice(): Promise<void> {
    const box = await this.#page.locator('.toast').boundingBox()
    if (!box) throw new Error('There is no message to tap')
    await this.#page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    await pause(100)
  }

  /** Waits for text to show. */
  async see(text: string): Promise<void> {
    await this.#page
      .waitForFunction(
        (wanted: string) =>
          ([...document.querySelectorAll('dialog[open]')].pop() ?? document.body).innerText
            .replaceAll('\u00a0', ' ')
            .includes(wanted),
        text,
        { timeout: WAIT_MS, polling: 50 },
      )
      .catch(async () => {
        throw new Error(`"${text}" never showed. On screen:\n${await this.text()}`)
      })
  }

  /** Waits for every open dialog to close, as they do after saving. */
  async closed(): Promise<void> {
    await this.#page
      .waitForFunction(() => document.querySelectorAll('dialog[open]').length === 0, undefined, {
        timeout: WAIT_MS,
        polling: 50,
      })
      .catch(async () => {
        throw new Error(`Still open:\n${await this.text()}`)
      })
  }

  /** Waits until the page has scrolled to a new entry, or to where it was left. */
  settled = () => pause(400)

  isOpen = async () => (await this.#page.locator('dialog[open]').count()) > 0

  /** A key of the keyboard, such as Backspace, in the field with the cursor. */
  press = (key: string) => this.#page.keyboard.press(key)

  /** The clock moves on while the app stays in sight, such as past midnight. Needs `now`. */
  passTime = (time: string) => this.#page.clock.setSystemTime(time)

  /** The app stays open while the phone is off, until a later time. Needs a clock set with `now`. */
  async sleepUntil(time: string): Promise<void> {
    await this.passTime(time)
    await this.read(`document.dispatchEvent(new Event('visibilitychange'))`)
  }

  /**
   * Android's back. An open dialog takes it first, for which Escape stands in, since a computer has
   * no such gesture. Otherwise it goes back in the browser's history.
   */
  async back(): Promise<void> {
    if (await this.isOpen()) {
      await this.#page.keyboard.press('Escape')
      await pause(STRAY_TAP_MS)
    } else await this.read(`history.back()`)
    await pause(100)
  }

  /** Opens the same page again, as when pulling it down. */
  reload = () => this.#page.reload()

  /** Leaves this much height, such as the 440 above an open keyboard. */
  height = (height: number) => this.#page.setViewportSize({ width: WIDTH, height })

  /** Scrolls to the end of the page. */
  toEnd = () => this.read(`window.scrollTo(0, document.documentElement.scrollHeight)`)

  /**
   * Whether the whole of something is on the screen as it is now, with nothing over it. Named by
   * its text, or by its label for a field.
   */
  async inSight(name: string): Promise<boolean> {
    const found = await this.#find(`"${name}"`, (root) => [
      root.getByText(name, { exact: true }).and(root.locator(':not(option)')),
      root.getByLabel(name, { exact: true }),
    ])
    return found.evaluate((element: Element) => {
      const { left, top, width, height } = element.getBoundingClientRect()
      return [top + 1, top + height / 2, top + height - 1].every((y): boolean => {
        const hit = document.elementFromPoint(left + width / 2, y)
        // A list lies unseen over the name of what was chosen in it, in the same label.
        const label = hit?.closest('label')
        if (!hit) return false
        return element.contains(hit) || hit.contains(element) || label?.contains(element) === true
      })
    })
  }

  /** Chooses a file in the page's only file field. */
  attach = (path: string) =>
    this.#page.locator('input[type=file]').setInputFiles(path, { timeout: WAIT_MS })

  /** Takes the phone off the network, or puts it back on. */
  offline = (off = true) => this.#context.setOffline(off)

  /** The path of the file the page saved last. */
  async downloaded(): Promise<string> {
    const end = Date.now() + WAIT_MS
    while (this.#files.length === 0) {
      if (Date.now() > end) throw new Error('Nothing was downloaded')
      await pause(30)
    }
    return this.#files[this.#files.length - 1] as string
  }

  /** Saves a picture of the screen. */
  async screenshot(path: string): Promise<void> {
    await this.#page.screenshot({ path })
  }
}

export interface Browser {
  phone(options: PhoneOptions): Promise<Phone>
  close(): Promise<void>
}

export async function openBrowser(): Promise<Browser> {
  const executablePath = process.env['CHROME_PATH']
  const chrome: Chrome = await chromium.launch(
    executablePath ? { executablePath } : { channel: 'chrome' },
  )
  const folder = mkdtempSync(join(tmpdir(), 'clover-browser-'))
  return {
    async phone({ url, now, dark = false, motion = false }) {
      const context = await chrome.newContext({
        viewport: { width: WIDTH, height: 740 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        timezoneId: 'Asia/Jakarta',
        colorScheme: dark ? 'dark' : 'light',
        reducedMotion: motion ? 'no-preference' : 'reduce',
        serviceWorkers: 'allow',
      })
      const page = await context.newPage()
      // The clock runs on from there.
      if (now) await page.clock.install({ time: now })
      const phone = new Phone(context, page, mkdtempSync(join(folder, 'phone-')))
      await page.goto(url)
      return phone
    },
    // Also what phones that were never closed left behind.
    async close() {
      await chrome.close()
      rmSync(folder, { recursive: true, force: true })
    },
  }
}
