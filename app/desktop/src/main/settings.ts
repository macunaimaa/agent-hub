import { app } from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import type { Settings } from '@shared/ipc'

const file = () => join(app.getPath('userData'), 'settings.json')

export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(readFileSync(file(), 'utf8')) as Partial<Settings>
    return { pythonPath: raw.pythonPath ?? '', hubDir: raw.hubDir ?? '' }
  } catch {
    return { pythonPath: '', hubDir: '' }
  }
}

export function saveSettings(settings: Settings): void {
  mkdirSync(app.getPath('userData'), { recursive: true })
  writeFileSync(file(), JSON.stringify(settings, null, 2))
}

/** Settings override, then $HUB_DIR, then ~/hub. */
export function resolveHubDir(settings: Settings): string {
  return settings.hubDir.trim() || process.env['HUB_DIR']?.trim() || join(homedir(), 'hub')
}
