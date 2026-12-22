import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { openBrowser, type Browser } from './browser.ts'
import { headersOfHost, serveApp, serveOtherSite, type Host } from './serve.ts'

/** What public/_headers promises: the app talks to nothing but itself. */

let app: Host
let other: Awaited<ReturnType<typeof serveOtherSite>>
let browser: Browser

beforeAll(async () => {
  app = await serveApp()
  other = await serveOtherSite()
  browser = await openBrowser()
})
afterAll(async () => {
  await browser?.close()
  await app?.close()
  await other?.close()
})

it('every file comes with the policy', async () => {
  const page = readFileSync(join(import.meta.dirname, '../dist/index.html'), 'utf8')
  const script = /src="([^"]+\.js)"/.exec(page)?.[1]
  expect(script).toBeDefined()
  for (const path of ['/', script, '/sw.js', '/manifest.webmanifest']) {
    const { headers } = await fetch(app.url + path)
    for (const [name, value] of Object.entries(headersOfHost())) {
      expect(headers.get(name), `${name} of ${path}`).toBe(value)
    }
  }
  expect(headersOfHost()['Content-Security-Policy']).toContain("connect-src 'self'")
})

it('another site is never reached: not by a request, a picture or a script', async () => {
  const phone = await browser.phone({ url: app.url })
  try {
    const result = await phone.read<string>(`(async () => {
      const blocked = await fetch(${JSON.stringify(other.url)}).then(() => false, () => true)
      const picture = await new Promise((done) => {
        const image = new Image()
        image.onload = () => done(false)
        image.onerror = () => done(true)
        image.src = ${JSON.stringify(other.url + '/picture.png')}
      })
      const script = await new Promise((done) => {
        const tag = document.createElement('script')
        tag.onload = () => done(false)
        tag.onerror = () => done(true)
        tag.src = ${JSON.stringify(other.url + '/script.js')}
        document.head.append(tag)
      })
      const inline = document.createElement('script')
      inline.textContent = 'window.ranInline = true'
      document.head.append(inline)
      return JSON.stringify({ blocked, picture, script, inline: !!window.ranInline })
    })()`)
    expect(JSON.parse(result)).toEqual({
      blocked: true,
      picture: true,
      script: true,
      inline: false,
    })
    expect(other.requests).toEqual([])
    // The browser says why, so that it is not mistaken for a broken page.
    expect(phone.errors.join('\n')).toContain('Content Security Policy')
    phone.errors.length = 0
  } finally {
    await phone.close()
  }
})

it('every page opens without breaking the policy', async () => {
  const phone = await browser.phone({ url: app.url })
  try {
    await phone.see('Add what you pay again and again')
    await phone.tap('Add a bill')
    await phone.see('Cancel')
    await phone.back()
    await phone.closed()
    await phone.tap('Settings')
    await phone.see('Export backup')
    expect(phone.errors).toEqual([])
  } finally {
    await phone.close()
  }
})
