// Folder projects: every subfolder of a root the owner added in Settings, with the Claude sessions run inside it.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, join, resolve, sep } from 'node:path'
import type { FolderProject, LiveState, WorkspaceGroup, WorkspaceSnapshot } from '@shared/workspace'
import type { SessionStore } from './sessions'
import { summarize, type Brief } from './transcript'

/** Untitled sessions older than this keep their first line: describing years of history is not worth the calls. */
const DESCRIBE_DAYS = 45

const SKIP = new Set(['node_modules', '__pycache__', 'venv', '.venv'])

function subfolders(root: string): string[] {
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !SKIP.has(d.name))
      .map((d) => join(root, d.name))
      .sort((a, b) => a.localeCompare(b))
  } catch {
    return []
  }
}

const readText = (path: string) => {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

/** Folder → hub project, from each hub project's `.roots` file. */
function hubRoots(hubDir: string): Map<string, string> {
  const map = new Map<string, string>()
  if (!existsSync(hubDir)) return map
  for (const project of subfolders(hubDir)) {
    for (const line of readText(join(project, '.roots')).split('\n')) {
      if (line.trim()) map.set(resolve(line.trim()), basename(project))
    }
  }
  return map
}

const inside = (folder: string, cwd: string) => cwd === folder || cwd.startsWith(folder + sep)

export function buildWorkspace(
  roots: string[],
  hubDir: string,
  store: SessionStore,
  descriptions: Record<string, string>,
  brief: Brief,
  live: Record<string, LiveState>,
): WorkspaceSnapshot {
  const recent = new Date(Date.now() - DESCRIBE_DAYS * 86400_000).toISOString()
  const linked = hubRoots(hubDir)
  const groups: WorkspaceGroup[] = roots
    .map((root) => resolve(root))
    .filter((root) => existsSync(root))
    .map((root) => ({
      root,
      name: basename(root),
      projects: subfolders(root).map(
        (path): FolderProject => ({
          path,
          name: basename(path),
          group: basename(root),
          hubProject: readText(join(path, '.hub')).trim() || linked.get(path) || null,
          sessions: [],
          lastActivity: '',
        }),
      ),
    }))
  // Longest folder first, so a session in work/a/b lands in work/a/b when both are projects.
  const folders = groups.flatMap((g) => g.projects).sort((a, b) => b.path.length - a.path.length)
  for (const state of store.all()) {
    if (state.turns.length === 0 || !state.cwd) continue
    const project = folders.find((p) => inside(p.path, state.cwd))
    if (!project) continue
    project.sessions.push(summarize(state, descriptions[state.id] ?? '', state.ended >= recent ? brief : undefined))
  }
  for (const project of folders) {
    project.sessions.sort((a, b) => b.ended.localeCompare(a.ended))
    project.lastActivity = project.sessions[0]?.ended ?? ''
  }
  return { generated: new Date().toISOString(), groups, live, ready: store.ready, scanned: store.scanned, total: store.total }
}
