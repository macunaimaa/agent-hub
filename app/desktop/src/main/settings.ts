import { app } from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { DEFAULT_SETTINGS, type Settings } from '@shared/ipc'

const file = () => join(app.getPath('userData'), 'settings.json')

export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(readFileSync(file(), 'utf8')) as Partial<Settings>
    return { ...DEFAULT_SETTINGS, ...raw, workspaceRoots: Array.isArray(raw.workspaceRoots) ? raw.workspaceRoots.filter((r) => typeof r === 'string') : [], dailyCapUsd: typeof raw.dailyCapUsd === 'number' ? raw.dailyCapUsd : DEFAULT_SETTINGS.dailyCapUsd }
  } catch {
    return { ...DEFAULT_SETTINGS }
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
