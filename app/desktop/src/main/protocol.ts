// hubpage://local/<absolute path>: serves HTML pages (and their assets) from the hub dir, read-only.
import { net, protocol } from 'electron'
import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PAGE_SCHEME } from '@shared/ipc'
import { isInside } from './paths'

export function registerPageScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: PAGE_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  ])
}

function decodePath(url: URL): string {
  let path = decodeURIComponent(url.pathname)
  // "/C:/Users/x" on Windows.
  if (/^\/[A-Za-z]:\//.test(path)) path = path.slice(1)
  return path
}

export function handlePages(getRoots: () => string[]): void {
  protocol.handle(PAGE_SCHEME, async (request) => {
    const url = new URL(request.url)
    let file: string
    try {
      file = realpathSync(resolve(decodePath(url)))
    } catch {
      return new Response('Not found', { status: 404 })
    }
    const roots = getRoots().flatMap((root) => {
      try {
        return [realpathSync(root)]
      } catch {
        return []
      }
    })
    if (!roots.some((root) => isInside(root, file))) return new Response('Forbidden', { status: 403 })
    return net.fetch(pathToFileURL(file).toString())
  })
}
