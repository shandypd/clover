import { execFileSync } from 'node:child_process'
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

/**
 * Makes a build a dev app: an app of its own beside the real one on the phone, with another name and
 * icon, that says which commit it is. Used only by `pnpm build:dev`.
 */

/** The same names as in public/, so that nothing else has to know. */
const ICONS = ['icon.svg', 'icon-192.png', 'icon-512.png']

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: import.meta.dirname, encoding: 'utf8' }).trim()

/** What is being built. A detached commit has no branch, so it goes by its own short name. */
function readBuild() {
  const commit = git('rev-parse', '--short', 'HEAD')
  const branch = git('branch', '--show-current') || commit
  return { branch, commit, builtAt: new Date().toISOString() }
}

/** The name under the icon: "Goals page" for feature/goals-page. */
export function appName(branch: string): string {
  const words = branch
    .replace(/^feature\//, '')
    .split(/[-_/]+/)
    .filter(Boolean)
    .join(' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const escapeHtml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

export function devIdentity(): Plugin {
  const build = readBuild()
  const shortName = appName(build.branch)
  const name = `Clover Dev: ${shortName}`
  let dist = ''
  return {
    name: 'dev-identity',
    apply: 'build',
    config: () => ({
      // Read in src/dev/DevSection.tsx.
      define: { __DEV_BUILD__: JSON.stringify(build) },
      // One script. A new version could otherwise replace the tools' file before this one fetched it,
      // which leaves a blank page.
      build: { rolldownOptions: { output: { codeSplitting: false } } },
    }),
    configResolved(config) {
      dist = join(config.root, config.build.outDir)
    },
    transformIndexHtml(html) {
      const title = '<title>Clover</title>'
      if (!html.includes(title)) throw new Error(`index.html no longer contains: ${title}`)
      return html.replace(title, () => `<title>${escapeHtml(name)}</title>`)
    },
    // The files of public/ are in place by now, and the list of offline files is made after this.
    writeBundle() {
      const path = join(dist, 'manifest.webmanifest')
      const manifest = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
      writeFileSync(path, JSON.stringify({ ...manifest, name, short_name: shortName }, null, 2))
      for (const icon of ICONS) copyFileSync(join(import.meta.dirname, icon), join(dist, icon))
    },
  }
}
