import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { devIdentity } from './dev-app/identity.ts'

const WORKER = 'sw.js'
/** Built files the app never asks for: the worker itself, and the host's settings. */
const NOT_KEPT = [WORKER, '_headers']

/**
 * Gives the service worker the list of built files to keep, and a version from their contents. A
 * new build therefore changes the worker, which tells the phone to fetch the new files.
 */
function offlineFiles(): Plugin {
  let dist = ''
  return {
    name: 'offline-files',
    apply: 'build',
    configResolved(config) {
      dist = join(config.root, config.build.outDir)
    },
    closeBundle() {
      const hash = createHash('sha256')
      const files = readdirSync(dist, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
        .sort()
      // The headers count too: the phone keeps them with each file, so a change must reach it.
      for (const path of files) hash.update(relative(dist, path)).update(readFileSync(path))
      const urls = files
        .map((path) => relative(dist, path).split(sep).join('/'))
        .filter((path) => !NOT_KEPT.includes(path))
        .map((path) => (path === 'index.html' ? '/' : `/${path}`))
      const path = join(dist, WORKER)
      const version = hash.digest('hex').slice(0, 12)
      let source = readFileSync(path, 'utf8')
      for (const [from, to] of [
        ["const VERSION = 'development'", `const VERSION = '${version}'`],
        ['const FILES = []', `const FILES = ${JSON.stringify(urls)}`],
      ] as const) {
        if (!source.includes(from)) throw new Error(`${WORKER} no longer contains: ${from}`)
        source = source.replace(from, to)
      }
      writeFileSync(path, source)
    },
  }
}

/** The mode of `pnpm build:dev`, which src/dev/devApp.ts also asks for. */
const DEV_APP = 'dev'

export default defineConfig(({ mode }) => ({
  plugins: [react(), mode === DEV_APP && devIdentity(), offlineFiles()],
  build: { outDir: mode === DEV_APP ? 'dist-dev' : 'dist' },
  // Browser data belongs to one address, so never drift to another port.
  server: { host: '127.0.0.1', port: 5180, strictPort: true },
  test: { include: ['src/**/*.test.ts'] },
}))
