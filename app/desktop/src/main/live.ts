// Which Claude Code sessions are open right now. Each running Claude Code process keeps
// ~/.claude/sessions/<pid>.json with its session id and status; a file whose process is gone is stale.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { LiveState } from '@shared/workspace'
import { claudeProjectsDir } from './sessions'

interface PidFile {
  pid?: number
  sessionId?: string
  status?: string
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM: the process exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** Session id → "working" while Claude is busy, "waiting" while it is open and idle. */
export function readLiveSessions(dir = join(claudeProjectsDir(), '..', 'sessions')): Record<string, LiveState> {
  const live: Record<string, LiveState> = {}
  let names: string[]
  try {
    names = readdirSync(dir).filter((n) => n.endsWith('.json'))
  } catch {
    return live
  }
  for (const name of names) {
    try {
      const file = JSON.parse(readFileSync(join(dir, name), 'utf8')) as PidFile
      if (!file.sessionId || typeof file.pid !== 'number' || !alive(file.pid)) continue
      // Two processes on one session: working wins over waiting.
      if (live[file.sessionId] !== 'working') live[file.sessionId] = file.status === 'busy' ? 'working' : 'waiting'
    } catch {
      // a file being rewritten: the next poll reads it
    }
  }
  return live
}
