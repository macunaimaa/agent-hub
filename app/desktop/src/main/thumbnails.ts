// Gallery thumbnails: render the page in a hidden, sandboxed window and cache the PNG by path + mtime + theme.
import { BrowserWindow, nativeTheme } from 'electron'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pageUrl, type ThumbnailRequest } from '@shared/ipc'

const WIDTH = 1280
const HEIGHT = 800
const OUTPUT_WIDTH = 640

export class Thumbnails {
  private queue: Promise<unknown> = Promise.resolve()
  private pending = new Map<string, Promise<string | null>>()

  constructor(private readonly cacheDir: string) {
    mkdirSync(cacheDir, { recursive: true })
  }

  get({ path, mtime }: ThumbnailRequest): Promise<string | null> {
    const theme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
    const key = createHash('sha1').update(`${path}|${mtime}|${theme}`).digest('hex')
    const file = join(this.cacheDir, key + '.png')
    if (existsSync(file)) return Promise.resolve(toDataUrl(readFileSync(file)))
    let job = this.pending.get(key)
    if (!job) {
      job = this.enqueue(() => this.capture(path, file)).finally(() => this.pending.delete(key))
      this.pending.set(key, job)
    }
    return job
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task)
    this.queue = run.catch(() => undefined)
    return run
  }

  private async capture(path: string, file: string): Promise<string | null> {
    const window = new BrowserWindow({
      show: false,
      width: WIDTH,
      height: HEIGHT,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, offscreen: true },
    })
    try {
      window.webContents.setAudioMuted(true)
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      window.webContents.on('will-navigate', (event) => event.preventDefault())
      const loaded = new Promise<void>((resolve) => window.webContents.once('did-finish-load', () => resolve()))
      void window.loadURL(pageUrl(path))
      await Promise.race([loaded, delay(8000)])
      await delay(500)
      const image = await window.webContents.capturePage()
      if (image.isEmpty()) return null
      const png = image.resize({ width: OUTPUT_WIDTH }).toPNG()
      writeFileSync(file, png)
      return toDataUrl(png)
    } catch {
      return null
    } finally {
      window.destroy()
    }
  }
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const toDataUrl = (png: Buffer) => 'data:image/png;base64,' + png.toString('base64')
