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
import { join } from 'node:path'
import { expect } from 'vitest'
import type { Phone } from './browser.ts'
import { serveApp, type Host } from './serve.ts'

const ROOT = join(import.meta.dirname, '..')

export interface ChangingHost extends Host {
  /** Puts another version online: the same app, with its scripts under other names. */
  publish(version: string): void
  /** Loses the scripts that are online, as when a new version is only partly there. */
  loseScripts(): void
}

/** A copy of a built app, on a host where a new version can come online. */
export async function serveChangingApp(built: 'dist' | 'dist-dev'): Promise<ChangingHost> {
  const folder = mkdtempSync(join(tmpdir(), 'clover-version-'))
  cpSync(join(ROOT, built), folder, { recursive: true })
  const host = await serveApp(folder)
  return {
    url: host.url,
    publish(version) {
      const assets = join(folder, 'assets')
      const scripts = readdirSync(assets).filter((name) => name.endsWith('.js'))
      const pages = [join(folder, 'index.html'), join(folder, 'sw.js')]
      for (const path of [...pages, ...scripts.map((name) => join(assets, name))]) {
        let text = readFileSync(path, 'utf8')
        for (const name of scripts) text = text.replaceAll(name, `${version}-${name}`)
        writeFileSync(path, text.replace(/const VERSION = '[^']+'/, `const VERSION = '${version}'`))
      }
      for (const name of scripts) renameSync(join(assets, name), join(assets, `${version}-${name}`))
    },
    loseScripts() {
      const assets = join(folder, 'assets')
      for (const name of readdirSync(assets).filter((file) => file.endsWith('.js'))) {
        rmSync(join(assets, name))
      }
    },
    async close() {
      await host.close()
      rmSync(folder, { recursive: true, force: true })
    },
  }
}

export const scriptShown = (phone: Phone) =>
  phone.read<string>(`document.querySelector('script[type=module]').src`)

/** Waits for the page to run this script. Reading fails for a moment while it reloads. */
export const seeScript = (phone: Phone, name: string) =>
  expect.poll(() => scriptShown(phone).catch(() => ''), { timeout: 5_000 }).toContain(name)
