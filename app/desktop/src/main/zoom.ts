// Interface size: ⌘+ / ⌘- / ⌘0 step through fixed factors, and the choice survives restarts.
import { app, type BrowserWindow } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const STEPS = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6, 1.8, 2]
const file = () => join(app.getPath('userData'), 'zoom.json')

function saved(): number {
  try {
    const factor = Number((JSON.parse(readFileSync(file(), 'utf8')) as { factor?: unknown }).factor)
    return STEPS.includes(factor) ? factor : 1
  } catch {
    return 1
  }
}

function set(window: BrowserWindow, factor: number): void {
  window.webContents.setZoomFactor(factor)
  mkdirSync(app.getPath('userData'), { recursive: true })
  writeFileSync(file(), JSON.stringify({ factor }))
}

/** Applies the saved size on every load (a reload resets Chromium's zoom). */
export function keepZoom(window: BrowserWindow): void {
  window.webContents.on('did-finish-load', () => window.webContents.setZoomFactor(saved()))
}

export function zoom(window: BrowserWindow | null, direction: 1 | -1 | 0): void {
  if (!window) return
  if (direction === 0) return set(window, 1)
  const current = window.webContents.getZoomFactor()
  const next = direction > 0 ? STEPS.find((s) => s > current + 0.001) : [...STEPS].reverse().find((s) => s < current - 0.001)
  if (next !== undefined) set(window, next)
}
