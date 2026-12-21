import { createServer, type Server } from 'node:http'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, resolve } from 'node:path'

/**
 * Serves a built app with the headers of public/_headers, read from that file. Cloudflare
 * does the same on the real host, so a missing or wrong header shows here. What differs: no
 * compression, no caching headers and no redirects, an unknown path is a plain 404, and only the `/*`
 * rule is understood (any other rule stops the tests, rather than being skipped).
 */

const ROOT = join(import.meta.dirname, '..')
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
}

/** The headers sent with every file, by name. */
export function headersOfHost(): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const line of readFileSync(join(ROOT, 'public/_headers'), 'utf8').split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    if (!line.startsWith(' ') && !line.startsWith('\t')) {
      if (line.trim() !== '/*') {
        throw new Error(`public/_headers has a rule the tests do not know: ${line.trim()}`)
      }
      continue
    }
    const colon = line.indexOf(':')
    headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim()
  }
  if (Object.keys(headers).length === 0) throw new Error('public/_headers has no headers')
  return headers
}

export interface Host {
  url: string
  close(): Promise<void>
}

/** The built app on a free port, or the dev app in dist-dev. */
export async function serveApp(folder = 'dist'): Promise<Host> {
  const headers = headersOfHost()
  const root = resolve(ROOT, folder)
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://host').pathname
    const file = normalize(path === '/' ? '/index.html' : decodeURIComponent(path))
    readFile(join(root, file)).then(
      (body) => {
        response.writeHead(200, {
          ...headers,
          // Some hosts add it, and the app once opened blank offline because of it.
          Vary: 'Origin',
          'Content-Type': TYPES[extname(file)] ?? 'text/plain',
        })
        response.end(body)
      },
      () => {
        response.writeHead(404, headers)
        response.end('Not found')
      },
    )
  })
  return listen(server)
}

/** A site of another address, which counts what reaches it. */
export async function serveOtherSite(): Promise<Host & { requests: string[] }> {
  const requests: string[] = []
  const server = createServer((request, response) => {
    requests.push(request.url ?? '')
    response.writeHead(200, { 'Access-Control-Allow-Origin': '*' })
    response.end('x')
  })
  return { ...(await listen(server)), requests }
}

async function listen(server: Server): Promise<Host> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}
